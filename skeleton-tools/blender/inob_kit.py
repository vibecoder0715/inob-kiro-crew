# inob Blender kit: shared helpers for the character build scripts (run headless):
#   blender -b --python <app>/blender/build_<name>.py -- <out_dir>
# Modeling (curves, skin, metaballs, booleans, displacement), procedural materials baked into
# shared texture atlases (Cycles), distance-based skinning, keyframed clips, GLB / VRM / VRMA
# export, and EEVEE preview renders. Blender 5.2 + the "VRM format" extension.
import bpy, bmesh, math, os, sys
from mathutils import Vector, Matrix, Euler, Quaternion

DEG = math.pi / 180.0


# ---------------------------------------------------------------- setup
def cli_args():
    a = sys.argv
    return a[a.index("--") + 1:] if "--" in a else []


def reset(vrm=False):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    import addon_utils
    addon_utils.enable("cycles", default_set=True)
    if vrm:
        addon_utils.enable("bl_ext.blender_org.vrm", default_set=True)
    sc = bpy.context.scene
    sc.render.fps = 30
    sc.unit_settings.system = "METRIC"
    return sc


def use_cycles_gpu(samples=4):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        for t in ("OPTIX", "CUDA"):
            try:
                prefs.compute_device_type = t
                prefs.get_devices()
                gpus = [d for d in prefs.devices if d.type == t]
                if gpus:
                    for d in prefs.devices:
                        d.use = d.type == t
                    sc.cycles.device = "GPU"
                    break
            except Exception:
                continue
    except Exception:
        pass
    sc.cycles.samples = samples
    sc.cycles.use_denoising = False
    return sc


def link(ob, coll=None):
    (coll or bpy.context.scene.collection).objects.link(ob)
    return ob


def activate(ob):
    bpy.context.view_layer.update()
    for o in list(bpy.context.view_layer.objects):
        if o is not None:
            o.select_set(False)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)


# ---------------------------------------------------------------- mesh building
def from_bm(name, bm, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if smooth:
        me.shade_smooth()
    return link(bpy.data.objects.new(name, me))


def sphere(name, r=1.0, loc=(0, 0, 0), scale=(1, 1, 1), rot=(0, 0, 0), seg=32, rings=16):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=r)
    ob = from_bm(name, bm)
    ob.location, ob.scale, ob.rotation_euler = loc, scale, Euler([v * DEG for v in rot])
    return bake_transform(ob)


def cube(name, size=(1, 1, 1), loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.0, bevel_seg=3):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    ob = from_bm(name, bm, smooth=False)
    ob.scale, ob.location, ob.rotation_euler = size, loc, Euler([v * DEG for v in rot])
    bake_transform(ob)
    if bevel > 0:
        m = ob.modifiers.new("bevel", "BEVEL")
        m.width, m.segments, m.limit_method = bevel, bevel_seg, "ANGLE"
        apply_mods(ob)
        ob.data.shade_smooth()
        ob.data.set_sharp_from_angle(angle=40 * DEG)
    return ob


def cylinder(name, r1, r2, depth, loc=(0, 0, 0), rot=(0, 0, 0), seg=32, cap=True):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=cap, cap_tris=False, segments=seg, radius1=r1, radius2=r2, depth=depth)
    ob = from_bm(name, bm)
    ob.location, ob.rotation_euler = loc, Euler([v * DEG for v in rot])
    bake_transform(ob)
    ob.data.set_sharp_from_angle(angle=50 * DEG)
    return ob


def torus(name, R, r, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), seg=48, rseg=12):
    pts = []
    for i in range(seg):
        a = i / seg * 2 * math.pi
        pts.append((math.cos(a) * R, math.sin(a) * R, 0))
    ob = tube(name, pts, r, cyclic=True, res=2, bevel_res=max(2, rseg // 4))
    ob.location, ob.rotation_euler, ob.scale = loc, Euler([v * DEG for v in rot]), scale
    return bake_transform(ob)


def tube(name, pts, radius, cyclic=False, res=8, bevel_res=4, profile=None, caps=True, tilt=None, smooth_curve=True):
    """Sweep a round (or `profile` (w, h) ellipse) section along points. radius: float or list per point."""
    cu = bpy.data.curves.new(name + "_crv", "CURVE")
    cu.dimensions = "3D"
    cu.resolution_u = res
    cu.use_fill_caps = caps
    sp = cu.splines.new("BEZIER" if smooth_curve else "POLY")
    n = len(pts)
    radii = radius if isinstance(radius, (list, tuple)) else [radius] * n
    if profile:
        # profile (w, h) is absolute; per-point radii only scale it relative to the first point
        r0 = radii[0] or 1.0
        radii = [r / r0 for r in radii]
    if smooth_curve:
        sp.bezier_points.add(n - 1)
        for i, (p, rr) in enumerate(zip(pts, radii)):
            bp = sp.bezier_points[i]
            bp.co = p
            bp.handle_left_type = bp.handle_right_type = "AUTO"
            bp.radius = rr
            if tilt:
                bp.tilt = tilt[i]
    else:
        sp.points.add(n - 1)
        for i, (p, rr) in enumerate(zip(pts, radii)):
            sp.points[i].co = (*p, 1)
            sp.points[i].radius = rr
    sp.use_cyclic_u = cyclic
    if profile:
        w, h = profile
        bev = bpy.data.curves.new(name + "_prof", "CURVE")
        bsp = bev.splines.new("BEZIER")
        bsp.bezier_points.add(3)
        for i, (x, y) in enumerate(((w, 0), (0, h), (-w, 0), (0, -h))):
            bsp.bezier_points[i].co = (x, y, 0)
            bsp.bezier_points[i].handle_left_type = bsp.bezier_points[i].handle_right_type = "AUTO"
        bsp.use_cyclic_u = True
        bev.resolution_u = bevel_res + 2
        bob = link(bpy.data.objects.new(name + "_prof", bev))
        cu.bevel_mode = "OBJECT"
        cu.bevel_object = bob
    else:
        cu.bevel_mode = "ROUND"
        cu.bevel_depth = 1.0
        cu.bevel_resolution = bevel_res
    cob = link(bpy.data.objects.new(name + "_c", cu))
    ob = to_mesh(cob, name)
    if profile:
        bpy.data.objects.remove(bpy.data.objects[name + "_prof"], do_unlink=True)
    return ob


def to_mesh(ob, name=None, keep=False):
    """Evaluated copy (modifiers, curves, metaballs applied) as a new mesh object."""
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev)
    new = link(bpy.data.objects.new(name or ob.name, me))
    new.matrix_world = ob.matrix_world.copy()
    if not keep:
        data = ob.data
        bpy.data.objects.remove(ob, do_unlink=True)
        if isinstance(data, bpy.types.Curve) and data.users == 0:
            bpy.data.curves.remove(data)
    if name:
        new.name = name
        new.data.name = name
    new.data.shade_smooth()
    return bake_transform(new)


def skin(name, verts, edges, radii, subsurf=2, smooth_shade=True):
    """Organic limb/body from a vertex skeleton (Skin + Subdivision modifiers)."""
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, edges, [])
    ob = link(bpy.data.objects.new(name, me))
    ob.modifiers.new("skin", "SKIN")
    for i, r in enumerate(radii):
        sv = me.skin_vertices[0].data[i]
        sv.radius = r if isinstance(r, (tuple, list)) else (r, r)
    me.skin_vertices[0].data[0].use_root = True
    if subsurf:
        m = ob.modifiers.new("sub", "SUBSURF")
        m.levels = m.render_levels = subsurf
    return to_mesh(ob, name)


def metaballs(name, balls, resolution=0.01, threshold=0.6):
    """balls: list of (co, radius, (sx, sy, sz) or None, type 'BALL'|'ELLIPSOID'|'CAPSULE', rot_euler_deg or None)."""
    mb = bpy.data.metaballs.new(name + "_mb")
    mb.resolution = resolution
    mb.render_resolution = resolution
    mb.threshold = threshold
    for b in balls:
        co, r = b[0], b[1]
        size = b[2] if len(b) > 2 else None
        kind = b[3] if len(b) > 3 else ("ELLIPSOID" if size else "BALL")
        rot = b[4] if len(b) > 4 else None
        el = mb.elements.new(type=kind)
        el.co, el.radius = co, r
        if size:
            el.size_x, el.size_y, el.size_z = size
        if rot:
            el.rotation = Euler([v * DEG for v in rot]).to_quaternion()
    ob = link(bpy.data.objects.new(name + "_mbo", mb))
    bpy.context.view_layer.update()
    return to_mesh(ob, name)


_MB_K = 0.575  # surface radius / element radius at threshold 0.6, stiffness 2 (calibrated)
_mb_seq = [0]


class MB:
    """Metaball sculpting: balls, ellipsoids, capsules (and negative cut-outs) blend into one smooth surface.
    Sizes are true surface radii (calibrated)."""

    def __init__(self, name, res=0.004):
        _mb_seq[0] += 1
        self.name = name
        self.mb = bpy.data.metaballs.new(f"mbfam{_mb_seq[0]}")
        self.mb.resolution = self.mb.render_resolution = res
        self.mb.threshold = 0.6

    def _el(self, kind, co, r, neg=False, stiff=2.0):
        el = self.mb.elements.new(type=kind)
        el.co, el.radius, el.stiffness, el.use_negative = co, r / _MB_K, stiff, neg
        return el

    def ball(self, co, r, neg=False):
        self._el("BALL", co, r, neg)
        return self

    def ell(self, co, size, rot=None, neg=False):
        """size = (rx, ry, rz) surface half-axes; rot = Euler degrees or Quaternion."""
        el = self._el("ELLIPSOID", co, 1.0, neg)
        el.size_x, el.size_y, el.size_z = size
        if rot is not None:
            el.rotation = rot if isinstance(rot, Quaternion) else Euler([v * DEG for v in rot]).to_quaternion()
        return self

    def cap(self, a, b, r, neg=False):
        """Capsule from a to b with surface radius r."""
        a, b = Vector(a), Vector(b)
        d = b - a
        el = self._el("CAPSULE", (a + b) / 2, r, neg)
        el.size_x = max(1e-4, d.length / 2)    # absolute half-length (calibrated: not scaled by radius)
        el.rotation = Vector((1, 0, 0)).rotation_difference(d.normalized()) if d.length > 1e-6 else Quaternion()
        return self

    def path(self, pts, r, step=None):
        """Capsules along a polyline; r may be a list (one per point)."""
        rr = r if isinstance(r, (list, tuple)) else [r] * len(pts)
        for i in range(len(pts) - 1):
            self.cap(pts[i], pts[i + 1], (rr[i] + rr[i + 1]) / 2)
        return self

    def mesh(self, name=None):
        ob = link(bpy.data.objects.new(self.name + "_mbo", self.mb))
        bpy.context.view_layer.update()
        return to_mesh(ob, name or self.name)


def bake_transform(ob):
    """Apply location/rotation/scale into the mesh data (object at origin, identity)."""
    if ob.type != "MESH":
        return ob
    ob.data.transform(ob.matrix_basis)
    ob.matrix_basis = Matrix.Identity(4)
    return ob


def apply_mods(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev)
    old = ob.data
    ob.modifiers.clear()
    ob.data = me
    me.name = old.name
    if old.users == 0:
        bpy.data.meshes.remove(old)
    return ob


def subdivide(ob, levels=1, simple=False):
    m = ob.modifiers.new("sub", "SUBSURF")
    m.levels = m.render_levels = levels
    if simple:
        m.subdivision_type = "SIMPLE"
    return apply_mods(ob)


_tex_seq = [0]


def displace(ob, strength=0.003, size=0.02, kind="CLOUDS", depth=3, mid=0.5, voronoi_metric=None, axis=None):
    """Geometric surface detail from a procedural texture (applied)."""
    _tex_seq[0] += 1
    t = bpy.data.textures.new(f"disp{_tex_seq[0]}", kind)
    if kind == "CLOUDS":
        t.noise_scale, t.noise_depth = size, depth
        t.noise_basis = "BLENDER_ORIGINAL"
    elif kind == "VORONOI":
        t.noise_scale = size
        if voronoi_metric:
            t.distance_metric = voronoi_metric
    elif kind == "STUCCI":
        t.noise_scale = size
    elif kind == "MUSGRAVE" and hasattr(t, "noise_scale"):
        t.noise_scale = size
    m = ob.modifiers.new("disp", "DISPLACE")
    m.texture, m.strength, m.mid_level = t, strength, mid
    m.texture_coords = "GLOBAL"
    if axis:
        m.direction = axis
    return apply_mods(ob)


def boolean(ob, cutter, op="DIFFERENCE", remove=True):
    m = ob.modifiers.new("bool", "BOOLEAN")
    m.operation, m.object, m.solver = op, cutter, "EXACT"
    apply_mods(ob)
    if remove:
        bpy.data.objects.remove(cutter, do_unlink=True)
    ob.data.shade_smooth()
    return ob


def join(objs, name):
    objs = [o for o in objs if o is not None]
    activate(objs[0])
    for o in objs:
        o.select_set(True)
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    ob.data.name = name
    return ob


def mirror_x(ob, name):
    """A mirrored copy across x = 0 (left -> right)."""
    me = ob.data.copy()
    me.transform(Matrix.Scale(-1, 4, (1, 0, 0)))
    me.flip_normals()
    new = link(bpy.data.objects.new(name, me))
    me.name = name
    for s in ob.material_slots:
        new.data.materials.append(s.material) if not new.data.materials else None
    return new


def smooth(ob, angle=None):
    ob.data.shade_smooth()
    if angle:
        ob.data.set_sharp_from_angle(angle=angle * DEG)
    return ob


def remesh(ob, voxel=0.004, smooth_iters=0, smooth_factor=0.5, adaptivity=0.0):
    """Voxel remesh (unions overlapping pieces into one clean organic surface), then optional smoothing."""
    m = ob.modifiers.new("remesh", "REMESH")
    m.mode, m.voxel_size, m.adaptivity = "VOXEL", voxel, adaptivity
    m.use_smooth_shade = True
    if smooth_iters:
        s = ob.modifiers.new("smooth", "LAPLACIANSMOOTH")
        s.iterations, s.lambda_factor, s.use_volume_preserve = smooth_iters, smooth_factor, True
    return apply_mods(smooth(ob))


def fuse(objs, name, voxel=0.004, smooth_iters=2, smooth_factor=0.5):
    """Join overlapping primitives and voxel-remesh them into one seamless sculpt-like mesh."""
    ob = join(objs, name)
    return remesh(ob, voxel, smooth_iters, smooth_factor)


def tris(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def budget(ob, max_tris):
    """Decimate (collapse) to at most max_tris triangles."""
    n = tris(ob)
    if n > max_tris:
        decimate(ob, max_tris / n)
        smooth(ob)
    return ob


def frame_matrix(p, u, f, t):
    """4x4 from an origin and three axis vectors (columns)."""
    m = Matrix.Identity(4)
    for i, v in enumerate((u, f, t)):
        m[0][i], m[1][i], m[2][i] = v[0], v[1], v[2]
    m[0][3], m[1][3], m[2][3] = p[0], p[1], p[2]
    return m


def transformed(ob, M):
    ob.data.transform(M)
    return ob


def decimate(ob, ratio):
    if ratio >= 1:
        return ob
    m = ob.modifiers.new("dec", "DECIMATE")
    m.ratio = ratio
    return apply_mods(ob)


def solidify(ob, thickness, offset=0.0):
    m = ob.modifiers.new("solid", "SOLIDIFY")
    m.thickness, m.offset = thickness, offset
    m.use_even_offset = True
    return apply_mods(ob)


def shape(ob, fn):
    """Move every vertex: fn(Vector world position) -> new position (tuple or Vector)."""
    for v in ob.data.vertices:
        v.co = Vector(fn(v.co.copy()))
    ob.data.update()
    return ob


def grid_surface(name, fn, nu=24, nv=16, cyclic_u=False):
    """Parametric patch: fn(u, v) -> (x, y, z) with u, v in 0..1."""
    bm = bmesh.new()
    cols = nu if cyclic_u else nu + 1
    verts = [[bm.verts.new(fn((i / nu), (j / nv))) for i in range(cols)] for j in range(nv + 1)]
    for j in range(nv):
        for i in range(nu):
            a = verts[j][i]
            b = verts[j][(i + 1) % cols] if cyclic_u else verts[j][i + 1]
            c = verts[j + 1][(i + 1) % cols] if cyclic_u else verts[j + 1][i + 1]
            d = verts[j + 1][i]
            bm.faces.new((a, b, c, d))
    return from_bm(name, bm)


def origin_to_center(ob):
    """Put the object origin at its bounding-box center (detached parts fly from there)."""
    me = ob.data
    if not len(me.vertices):
        return ob
    xs = [v.co for v in me.vertices]
    lo = Vector((min(p.x for p in xs), min(p.y for p in xs), min(p.z for p in xs)))
    hi = Vector((max(p.x for p in xs), max(p.y for p in xs), max(p.z for p in xs)))
    c = (lo + hi) / 2
    mw = ob.matrix_world.copy()
    me.transform(Matrix.Translation(-c))
    ob.matrix_world = mw @ Matrix.Translation(c)
    return ob


def scatter_along(pts, fn):
    """Call fn(point, tangent, t) for each point of a polyline; returns the objects fn made."""
    out = []
    n = len(pts)
    for i, p in enumerate(pts):
        a = Vector(pts[max(0, i - 1)])
        b = Vector(pts[min(n - 1, i + 1)])
        out.append(fn(Vector(p), (b - a).normalized(), i / max(1, n - 1)))
    return [o for o in out if o is not None]


def helix(center, axis, radius, z0, z1, turns, n=60, phase=0.0):
    """Points of a helix around an axis-aligned line ('X', 'Y', 'Z') through center."""
    out = []
    for i in range(n + 1):
        t = i / n
        a = phase + t * turns * 2 * math.pi
        h = z0 + (z1 - z0) * t
        c, s = math.cos(a) * radius, math.sin(a) * radius
        if axis == "Z":
            out.append((center[0] + c, center[1] + s, h))
        elif axis == "X":
            out.append((h, center[1] + c, center[2] + s))
        else:
            out.append((center[0] + c, h, center[2] + s))
    return out


def cone_to(name, base, tip, r, seg=16, curve=0.0, curl_dir=(0, 0, -1)):
    """A claw / fang / spike: a tapering (optionally curved) horn from `base` to `tip`."""
    a, b = Vector(base), Vector(tip)
    c = Vector(curl_dir)
    pts = [tuple(a.lerp(b, t) + c * curve * math.sin(t * math.pi * 0.9) * (b - a).length) for t in (0, 0.25, 0.5, 0.75, 1.0)]
    radii = [r * (1 - t) ** 1.15 + 1e-4 for t in (0, 0.25, 0.5, 0.75, 1.0)]
    return tube(name, pts, radii, res=4, bevel_res=max(2, seg // 6), caps=True)


def rock(name, size, loc, rot=(0, 0, 0), chip=0.25, seed=0, detail=0.004, subdiv=2):
    """A faceted rock slab: beveled box, randomly chipped corners (deterministic), noise displaced."""
    import random
    rnd = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= size[0] * (1 + rnd.uniform(-chip, chip))
        v.co.y *= size[1] * (1 + rnd.uniform(-chip, chip))
        v.co.z *= size[2] * (1 + rnd.uniform(-chip * 0.6, chip))
    for _ in range(3):
        n = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(0, 1))).normalized()
        d = max(size) * rnd.uniform(0.32, 0.45)
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=n * d, plane_no=n, clear_outer=True)
        ret = bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
    ob = from_bm(name, bm, smooth=False)
    m = ob.modifiers.new("bev", "BEVEL")
    m.width, m.segments, m.limit_method, m.angle_limit = min(size) * 0.18, 2, "ANGLE", 30 * DEG
    m2 = ob.modifiers.new("sub", "SUBSURF")
    m2.levels = m2.render_levels = subdiv
    apply_mods(ob)
    displace(ob, detail, max(size) * 0.6, "VORONOI")
    displace(ob, detail * 0.4, max(size) * 0.15, "CLOUDS")
    ob.rotation_euler = Euler([v * DEG for v in rot])
    ob.location = loc
    bake_transform(ob)
    return smooth(ob, 35)


def plate(name, size, loc, rot=(0, 0, 0), bevel=0.15, taper=0.0, seg=3):
    """Hard-surface armor plate: a box (optionally tapered on +Z) with crisp beveled edges."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        k = 1 - taper if v.co.z > 0 else 1
        v.co.x *= size[0] * k
        v.co.y *= size[1] * (1 - taper * 0.5 if v.co.z > 0 else 1)
        v.co.z *= size[2]
    ob = from_bm(name, bm, smooth=False)
    m = ob.modifiers.new("bev", "BEVEL")
    m.width, m.segments, m.limit_method, m.angle_limit = min(size) * bevel, seg, "ANGLE", 30 * DEG
    m.harden_normals = True
    apply_mods(ob)
    ob.rotation_euler = Euler([v * DEG for v in rot])
    ob.location = loc
    bake_transform(ob)
    return smooth(ob, 40)


def ribbon(name, pts, width, normal=(0, 0, 1), twist=0.0, thickness=0.004):
    """A flat cloth ribbon along points (width may vary per point), solidified.
    `normal` is the ribbon's face normal: one vector, or one per point (e.g. radial for a wrap)."""
    bm = bmesh.new()
    n = len(pts)
    ws = width if isinstance(width, (list, tuple)) else [width] * n
    per_point = len(normal) == n and isinstance(normal[0], (list, tuple, Vector))
    rows = []
    for i, p in enumerate(pts):
        a = Vector(pts[max(0, i - 1)])
        b = Vector(pts[min(n - 1, i + 1)])
        t = (b - a).normalized()
        side = t.cross(Vector(normal[i] if per_point else normal)).normalized()
        ang = twist * i / max(1, n - 1)
        side = (Quaternion(t, ang) @ side)
        rows.append((bm.verts.new(Vector(p) - side * ws[i] / 2), bm.verts.new(Vector(p) + side * ws[i] / 2)))
    for i in range(n - 1):
        bm.faces.new((rows[i][0], rows[i][1], rows[i + 1][1], rows[i + 1][0]))
    ob = from_bm(name, bm)
    subdivide(ob, 1)
    return solidify(ob, thickness, 0.0)


def lerp(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def arc_pts(center, rx, ry, z0, a0, a1, n, dz=0.0, sag=0.0):
    """Points on an ellipse in the XY plane (a in degrees, 0 = +Y), z falling by dz over the arc."""
    cx, cy = center
    out = []
    for i in range(n + 1):
        t = i / n
        a = (a0 + (a1 - a0) * t) * DEG
        out.append((cx + math.sin(a) * rx, cy + math.cos(a) * ry, z0 - dz * t - sag * math.sin(t * math.pi)))
    return out


# ---------------------------------------------------------------- materials (procedural, for baking)
class NT:
    """Tiny node-tree builder."""

    def __init__(self, mat):
        self.m = mat
        self.t = mat.node_tree
        self.n = self.t.nodes
        self.x = -1200

    def node(self, kind, **props):
        nd = self.n.new(kind)
        nd.location = (self.x, len(self.n) * -40 % 800)
        self.x += 40
        for k, v in props.items():
            if k.startswith("in_"):
                key = k[3:].replace("_", " ")
                nd.inputs[key].default_value = v
            else:
                setattr(nd, k, v)
        return nd

    def link(self, a, b):
        self.t.links.new(a, b)
        return b

    def coord(self, kind="Object", scale=1.0):
        tc = self.node("ShaderNodeTexCoord")
        if scale == 1.0:
            return tc.outputs[kind]
        mp = self.node("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (scale, scale, scale) if not isinstance(scale, tuple) else scale
        self.link(tc.outputs[kind], mp.inputs["Vector"])
        return mp.outputs["Vector"]

    def noise(self, vec, scale=5.0, detail=4.0, rough=0.5, distortion=0.0, dims="3D"):
        nd = self.node("ShaderNodeTexNoise", noise_dimensions=dims)
        nd.inputs["Scale"].default_value = scale
        nd.inputs["Detail"].default_value = detail
        nd.inputs["Roughness"].default_value = rough
        nd.inputs["Distortion"].default_value = distortion
        if vec is not None:
            self.link(vec, nd.inputs["Vector"])
        return nd

    def voronoi(self, vec, scale=5.0, feature="F1", metric="EUCLIDEAN", randomness=1.0):
        nd = self.node("ShaderNodeTexVoronoi", feature=feature, distance=metric)
        nd.inputs["Scale"].default_value = scale
        nd.inputs["Randomness"].default_value = randomness
        if vec is not None:
            self.link(vec, nd.inputs["Vector"])
        return nd

    def wave(self, vec, scale=5.0, distortion=2.0, detail=2.0, kind="BANDS", direction="X", profile="SIN"):
        nd = self.node("ShaderNodeTexWave", wave_type=kind, wave_profile=profile)
        if kind == "BANDS":
            nd.bands_direction = direction
        else:
            nd.rings_direction = direction
        nd.inputs["Scale"].default_value = scale
        nd.inputs["Distortion"].default_value = distortion
        nd.inputs["Detail"].default_value = detail
        if vec is not None:
            self.link(vec, nd.inputs["Vector"])
        return nd

    def ramp(self, fac, stops):
        """stops: [(pos, (r, g, b[, a])), ...]"""
        nd = self.node("ShaderNodeValToRGB")
        cr = nd.color_ramp
        while len(cr.elements) > len(stops):
            cr.elements.remove(cr.elements[-1])
        while len(cr.elements) < len(stops):
            cr.elements.new(0.5)
        for el, (p, c) in zip(cr.elements, stops):
            el.position = p
            el.color = (*c, 1.0) if len(c) == 3 else c
        self.link(fac, nd.inputs["Fac"])
        return nd.outputs["Color"]

    def math(self, op, a, b=None, clamp=False):
        nd = self.node("ShaderNodeMath", operation=op, use_clamp=clamp)
        for i, v in enumerate((a, b)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                nd.inputs[i].default_value = v
            else:
                self.link(v, nd.inputs[i])
        return nd.outputs[0]

    def mix(self, fac, a, b, blend="MIX"):
        nd = self.node("ShaderNodeMix", data_type="RGBA", blend_type=blend)
        ins = [s for s in nd.inputs if s.enabled]
        fac_s, a_s, b_s = ins[0], ins[1], ins[2]
        for s, v in ((fac_s, fac), (a_s, a), (b_s, b)):
            if isinstance(v, (int, float)):
                s.default_value = v if s is fac_s else (v, v, v, 1.0)
            elif isinstance(v, tuple):
                s.default_value = (*v, 1.0) if len(v) == 3 else v
            else:
                self.link(v, s)
        return [o for o in nd.outputs if o.enabled][0]

    def bump(self, height, strength=0.5, distance=0.02, normal=None):
        nd = self.node("ShaderNodeBump")
        nd.inputs["Strength"].default_value = strength
        nd.inputs["Distance"].default_value = distance
        self.link(height, nd.inputs["Height"])
        if normal is not None:
            self.link(normal, nd.inputs["Normal"])
        return nd.outputs["Normal"]

    def bsdf(self):
        return self.n.get("Principled BSDF")


def proc_material(name, color=(0.8, 0.8, 0.8), rough=0.5, metal=0.0, emit=None, emit_strength=0.0, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = emit_strength
    if alpha < 1:
        b.inputs["Alpha"].default_value = alpha
    return m, NT(m)


def flat_material(name, color, rough=0.5, metal=0.0, emit=None, emit_strength=0.0, alpha=1.0):
    m, _ = proc_material(name, color, rough, metal, emit, emit_strength, alpha)
    m["inob_flat"] = True
    return m


def assign(ob, mat):
    ob.data.materials.clear()
    ob.data.materials.append(mat)
    return ob


# ---------------------------------------------------------------- baking into atlases
def _uv_pack(objs, margin=0.002, angle=66.0):
    bpy.ops.object.mode_set(mode="OBJECT") if bpy.context.object and bpy.context.object.mode != "OBJECT" else None
    activate(objs[0])
    for o in objs:
        o.select_set(True)
        if not o.data.uv_layers:
            o.data.uv_layers.new(name="UVMap")
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=angle * DEG, island_margin=margin, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=margin, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")


def _image(name, size, data, alpha=False):
    img = bpy.data.images.new(name, size, size, alpha=alpha, float_buffer=False)
    img.colorspace_settings.name = "Non-Color" if data else "sRGB"
    return img


def _bake(objs, mat, img, kind, socket=None, margin=8):
    nt = mat.node_tree
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.nodes.active = tex
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    bsdf = nt.nodes["Principled BSDF"]
    restore = None
    if socket:
        em = nt.nodes.new("ShaderNodeEmission")
        src = bsdf.inputs[socket]
        if src.is_linked:
            nt.links.new(src.links[0].from_socket, em.inputs["Color"])
        else:
            v = src.default_value
            em.inputs["Color"].default_value = (v, v, v, 1) if isinstance(v, float) else tuple(v)
        old = out.inputs["Surface"].links[0].from_socket
        nt.links.new(em.outputs[0], out.inputs["Surface"])
        restore = (old, em)
    activate(objs[0])
    for o in objs:
        o.select_set(True)
    sc = bpy.context.scene
    sc.render.bake.margin = margin
    if kind == "NORMAL":
        bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT", margin=margin, use_clear=True)
    elif kind == "AO":
        bpy.ops.object.bake(type="AO", margin=margin, use_clear=True)
    else:
        bpy.ops.object.bake(type="EMIT", margin=margin, use_clear=True)
    if restore:
        nt.links.new(restore[0], out.inputs["Surface"])
        nt.nodes.remove(restore[1])
    nt.nodes.remove(tex)
    return img


def _save(img, path, fmt):
    img.filepath_raw = path
    img.file_format = fmt
    if fmt == "JPEG":
        bpy.context.scene.render.image_settings.quality = 92
    img.save()
    img.filepath = path
    img.source = "FILE"
    img.reload()
    img.pack()
    return img


def bake_atlas(name, objs, mat, size, outdir, maps=("color", "rough", "normal"), ao=0.0, metal_map=False,
               emit_strength=0.0, color_fmt="JPEG", normal_fmt="PNG", alpha_blend=False, ao_dist=0.05):
    """Bake a procedural material on `objs` into one shared atlas; replace it with an image-based PBR material."""
    os.makedirs(outdir, exist_ok=True)
    for o in objs:
        assign(o, mat)
    _uv_pack(objs)
    use_cycles_gpu(samples=8 if ao else 4)
    imgs = {}
    if "color" in maps:
        imgs["color"] = _bake(objs, mat, _image(f"{name}_color", size, False), "EMIT", "Base Color")
        if ao > 0:
            # local AO only (crevices, contact): a long AO distance would darken whole concave parts
            # such as the inside of a ribcage, which the stage lighting already shades
            sc = bpy.context.scene
            if not sc.world:
                sc.world = bpy.data.worlds.new("World")
            sc.world.light_settings.distance = ao_dist
            aoi = _bake(objs, mat, _image(f"{name}_ao", size, True), "AO")
            c, a = list(imgs["color"].pixels), list(aoi.pixels)
            import numpy as np
            cp = np.array(imgs["color"].pixels[:], dtype=np.float32).reshape(-1, 4)
            ap = np.array(aoi.pixels[:], dtype=np.float32).reshape(-1, 4)
            f = 1.0 - ao + ao * ap[:, :1]
            cp[:, :3] *= f
            imgs["color"].pixels[:] = cp.ravel()
            bpy.data.images.remove(aoi)
    if "rough" in maps:
        imgs["rough"] = _bake(objs, mat, _image(f"{name}_rough", size // 2, True), "EMIT", "Roughness")
    if metal_map:
        imgs["metal"] = _bake(objs, mat, _image(f"{name}_metal", size // 2, True), "EMIT", "Metallic")
    if "normal" in maps:
        imgs["normal"] = _bake(objs, mat, _image(f"{name}_normal", size, True), "NORMAL")
    if "emit" in maps:
        imgs["emit"] = _bake(objs, mat, _image(f"{name}_emit", size // 2, False), "EMIT", "Emission Color")
    for k, img in imgs.items():
        fmt = normal_fmt if k == "normal" else color_fmt
        ext = ".png" if fmt == "PNG" else ".jpg"
        _save(img, os.path.join(outdir, f"{name}_{k}{ext}"), fmt)
    # final material
    b0 = mat.node_tree.nodes["Principled BSDF"]
    final = bpy.data.materials.new(name)
    final.use_nodes = True
    nt = final.node_tree
    b = nt.nodes["Principled BSDF"]
    for key in ("Metallic", "Roughness", "Alpha", "Emission Strength"):
        b.inputs[key].default_value = b0.inputs[key].default_value
    b.inputs["Emission Strength"].default_value = emit_strength

    def tex(img, data):
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = img
        if data:
            img.colorspace_settings.name = "Non-Color"
        return t
    if "color" in imgs:
        nt.links.new(tex(imgs["color"], False).outputs["Color"], b.inputs["Base Color"])
    else:
        b.inputs["Base Color"].default_value = b0.inputs["Base Color"].default_value
    if "rough" in imgs:
        nt.links.new(tex(imgs["rough"], True).outputs["Color"], b.inputs["Roughness"])
    if "metal" in imgs:
        nt.links.new(tex(imgs["metal"], True).outputs["Color"], b.inputs["Metallic"])
    if "normal" in imgs:
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(tex(imgs["normal"], True).outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    if "emit" in imgs:
        nt.links.new(tex(imgs["emit"], False).outputs["Color"], b.inputs["Emission Color"])
    if alpha_blend or b0.inputs["Alpha"].default_value < 1:
        final.surface_render_method = "BLENDED"
    for o in objs:
        assign(o, final)
    return final


# ---------------------------------------------------------------- armature, skinning, animation
class Rig:
    def __init__(self, name="Armature"):
        self.data = bpy.data.armatures.new(name)
        self.ob = link(bpy.data.objects.new(name, self.data))
        self.ob.show_in_front = True
        activate(self.ob)
        bpy.ops.object.mode_set(mode="EDIT")
        self.edit = True

    def bone(self, name, head, tail, parent=None, roll=0.0, deform=True):
        b = self.data.edit_bones.new(name)
        b.head, b.tail, b.roll = head, tail, roll * DEG
        b.use_deform = deform
        if parent:
            b.parent = self.data.edit_bones[parent]
            b.use_connect = False
        return b

    def chain(self, prefix, pts, parent=None):
        names = []
        for i in range(len(pts) - 1):
            n = f"{prefix}{i + 1:02d}"
            self.bone(n, pts[i], pts[i + 1], names[-1] if names else parent)
            names.append(n)
        return names

    def done(self):
        bpy.ops.object.mode_set(mode="OBJECT")
        self.edit = False
        for pb in self.ob.pose.bones:
            pb.rotation_mode = "QUATERNION"
        return self

    def attach_rigid(self, ob, bone):
        """Parent a rigid mesh to one bone, keeping its world placement (detachable in three.js)."""
        mw = ob.matrix_world.copy()
        ob.parent = self.ob
        ob.parent_type = "BONE"
        ob.parent_bone = bone
        bpy.context.view_layer.update()
        ob.matrix_world = mw
        return ob

    def skin(self, ob, bones=None, power=6.0, max_infl=3, radius_scale=1.0, groups=None):
        """Distance-based skin weights to bone segments (rest pose). groups: {vertex_index: bone} overrides."""
        bl = [b for b in self.data.bones if b.use_deform and (bones is None or b.name in bones)]
        segs = [(b.name, Vector(b.head_local), Vector(b.tail_local)) for b in bl]
        vg = {n: ob.vertex_groups.new(name=n) for n, _, _ in segs}
        mw = ob.matrix_world
        for v in ob.data.vertices:
            p = mw @ v.co
            ds = []
            for n, a, b in segs:
                ab = b - a
                t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-9)))
                d = (p - (a + ab * t)).length
                ds.append((d + 1e-4, n))
            ds.sort()
            near = ds[:max_infl]
            w = [(1.0 / (d ** power), n) for d, n in near]
            s = sum(x for x, _ in w)
            for x, n in w:
                if x / s > 0.01:
                    vg[n].add([v.index], x / s, "REPLACE")
        m = ob.modifiers.new("Armature", "ARMATURE")
        m.object = self.ob
        ob.parent = self.ob
        return ob

    def skin_rigid(self, ob, bone):
        g = ob.vertex_groups.new(name=bone)
        g.add([v.index for v in ob.data.vertices], 1.0, "REPLACE")
        m = ob.modifiers.new("Armature", "ARMATURE")
        m.object = self.ob
        ob.parent = self.ob
        return ob


def rest_rot(rig, bone):
    return rig.data.bones[bone].matrix_local.to_3x3().to_quaternion()


def world_delta(rig, bone, euler_deg):
    """Pose quaternion that rotates `bone` by an Euler (X, Y, Z world axes at rest, degrees)."""
    rest = rest_rot(rig, bone)
    r = Euler([v * DEG for v in euler_deg], "XYZ").to_quaternion()
    return rest.inverted() @ r @ rest


def pose(rig, frame, rots=None, locs=None):
    """rots: {bone: (x, y, z) degrees in world rest axes}; locs: {bone: (x, y, z) world offset}. Keys every bone given."""
    for bone, e in (rots or {}).items():
        pb = rig.ob.pose.bones[bone]
        pb.rotation_quaternion = world_delta(rig, bone, e)
        pb.keyframe_insert("rotation_quaternion", frame=frame)
    for bone, l in (locs or {}).items():
        pb = rig.ob.pose.bones[bone]
        rest = rest_rot(rig, bone)
        pb.location = rest.inverted() @ Vector(l)
        pb.keyframe_insert("location", frame=frame)


def clip(rig, name, keyframes, loop=False, all_bones=None):
    """keyframes: [(frame, rots, locs), ...]. Unlisted bones keep rest pose. Returns the action."""
    ob = rig.ob
    ob.animation_data_create()
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    ob.animation_data.action = act
    for pb in ob.pose.bones:
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)
    # Key every bone's rotation (and the hips' location) in every clip, so no clip inherits another
    # clip's leftover pose: a bone missing from an action keeps whatever the last action set, in Blender
    # and when three.js cross-fades between clips.
    rot_bones = {pb.name for pb in ob.pose.bones if pb.bone.use_deform}
    loc_bones = {"hips"} if "hips" in ob.pose.bones else set()
    for _, r, l in keyframes:
        rot_bones |= set((r or {}).keys())
        loc_bones |= set((l or {}).keys())
    # A bone not listed in a keyframe holds its previous value (rest before the first mention).
    for f, _, _ in keyframes:
        pose(rig, f, {b: _prev(keyframes, f, b, 1) for b in rot_bones}, {b: _prev(keyframes, f, b, 2) for b in loc_bones})
    for fc in _fcurves(act):
        for kp in fc.keyframe_points:
            kp.interpolation = "BEZIER"
            kp.handle_left_type = kp.handle_right_type = "AUTO_CLAMPED"
    act["inob_frames"] = (keyframes[0][0], keyframes[-1][0])
    act["inob_loop"] = loop
    ob.animation_data.action = None
    return act


def _fcurves(act):
    if hasattr(act, "fcurves") and len(getattr(act, "fcurves", [])):
        return list(act.fcurves)
    out = []
    for layer in getattr(act, "layers", []):
        for strip in layer.strips:
            for bag in strip.channelbags:
                out.extend(bag.fcurves)
    return out


def _prev(kfs, frame, bone, slot):
    last = (0, 0, 0)
    for k in kfs:
        if k[0] > frame:
            break
        d = k[slot] or {}
        if bone in d:
            last = d[bone]
    return last


def set_frame_range(act):
    a, b = act["inob_frames"]
    sc = bpy.context.scene
    sc.frame_start, sc.frame_end = int(a), int(b)


# ---------------------------------------------------------------- export
def tidy_mesh_names():
    """Name every mesh datablock after its object, so exported glTF meshes carry the part name
    (the scanner lists mesh names as parts; leftover datablocks otherwise yield "ribcage.001")."""
    for m in [m for m in bpy.data.meshes if m.users == 0]:
        bpy.data.meshes.remove(m)
    obs = [o for o in bpy.context.scene.objects if o.type == "MESH" and o.data.users == 1]
    for i, o in enumerate(obs):
        o.data.name = f"__tmp_mesh_{i}"
    for o in obs:
        o.data.name = o.name


def export_glb(path, rig_ob=None):
    tidy_mesh_names()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    for o in bpy.context.scene.objects:
        o.select_set(o.type in ("MESH", "ARMATURE"))
    if rig_ob and rig_ob.animation_data:
        rig_ob.animation_data.action = None
    kw = dict(filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_yup=True,
              export_animations=True, export_animation_mode="ACTIONS", export_morph=True, export_skins=True,
              export_image_format="AUTO", export_force_sampling=True, export_frame_range=False,
              export_optimize_animation_size=True, export_reset_pose_bones=True, export_def_bones=True)
    try:
        bpy.ops.export_scene.gltf(**kw)
    except TypeError:
        kw.pop("export_def_bones", None)
        bpy.ops.export_scene.gltf(**kw)
    return path


def export_vrm(path, rig_ob):
    tidy_mesh_names()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    # sparse shape keys: a mouth morph on a big merged mesh stores only the vertices that move
    adv = dict(enable_advanced_preferences=True, export_try_sparse_sk=True, export_all_influences=False,
               export_lights=False, export_gltf_animations=False)
    try:
        return bpy.ops.export_scene.vrm(filepath=path, ignore_warning=True, armature_object_name=rig_ob.name, **adv)
    except TypeError:
        return bpy.ops.export_scene.vrm(filepath=path, ignore_warning=True, armature_object_name=rig_ob.name)


def export_vrma(path, rig_ob, act):
    rig_ob.animation_data_create()
    for t in rig_ob.animation_data.nla_tracks:
        t.mute = True
    rig_ob.animation_data.action = act
    set_frame_range(act)
    r = bpy.ops.export_scene.vrma(filepath=path, armature_object_name=rig_ob.name)
    rig_ob.animation_data.action = None
    return r


# ---------------------------------------------------------------- preview renders
def preview(path, target=(0, 0, 0.9), dist=4.2, height=1.0, lens=50, size=(900, 1200), yaw=0.0, world=(0.03, 0.03, 0.04),
            act=None, frame=None, rig_ob=None, key_energy=420, fill=(0.6, 0.7, 1.0)):
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.view_settings.view_transform = "Standard"      # the app's three.js stage renders sRGB without tone mapping
    sc.view_settings.look = "None"
    sc.render.resolution_x, sc.render.resolution_y = size
    sc.render.film_transparent = False
    if not sc.world:
        sc.world = bpy.data.worlds.new("World")
    sc.world.use_nodes = True
    sc.world.node_tree.nodes["Background"].inputs["Color"].default_value = (*world, 1)
    sc.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
    tmp = []
    cam_d = bpy.data.cameras.new("pcam")
    cam_d.lens = lens
    cam = link(bpy.data.objects.new("pcam", cam_d))
    y = -dist * math.cos(yaw * DEG)
    x = dist * math.sin(yaw * DEG)
    cam.location = (target[0] + x, target[1] + y, target[2] + height)
    d = Vector(target) - cam.location
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    sc.camera = cam
    tmp.append(cam)
    for (lx, ly, lz), e, col in (((-2.5, -3, 3.5), key_energy, (1, 0.97, 0.92)), ((3, -2, 2), key_energy * 0.45, fill), ((0, 3.5, 3), key_energy * 0.8, (1, 1, 1))):
        ld = bpy.data.lights.new("pl", "AREA")
        ld.energy, ld.size, ld.color = e, 2.5, col
        lo = link(bpy.data.objects.new("pl", ld))
        lo.location = (target[0] + lx, target[1] + ly, target[2] + lz)
        lo.rotation_euler = (Vector(target) - lo.location).to_track_quat("-Z", "Y").to_euler()
        tmp.append(lo)
    if rig_ob and act:
        rig_ob.animation_data_create()
        for t in rig_ob.animation_data.nla_tracks:
            t.mute = True
        for pb in rig_ob.pose.bones:
            pb.rotation_quaternion = (1, 0, 0, 0)
            pb.location = (0, 0, 0)
        rig_ob.animation_data.action = act
        sc.frame_set(int(frame if frame is not None else act["inob_frames"][0]))
    else:
        sc.frame_set(1)
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    if rig_ob and act:
        rig_ob.animation_data.action = None
    for o in tmp:
        bpy.data.objects.remove(o, do_unlink=True)
    return path


def report(path):
    import json, struct
    b = open(path, "rb").read()
    n = struct.unpack_from("<I", b, 12)[0]
    j = json.loads(b[20:20 + n])
    print(f"REPORT {os.path.basename(path)} {len(b) / 1e6:.1f} MB nodes={len(j.get('nodes', []))} meshes={len(j.get('meshes', []))} "
          f"anims={[a.get('name') for a in j.get('animations', [])]} images={[(i.get('mimeType'), i.get('name')) for i in j.get('images', [])]}")
    return j
