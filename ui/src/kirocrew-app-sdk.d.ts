declare module "@kirocrew/app-sdk" {
  export interface AppApi {
    raw(path: string, init?: RequestInit): Promise<Response>;
    request<T = unknown>(path: string, init?: RequestInit): Promise<T>;
    get<T = unknown>(path: string): Promise<T>;
    post<T = unknown>(path: string, body?: unknown): Promise<T>;
    put<T = unknown>(path: string, body?: unknown): Promise<T>;
    patch<T = unknown>(path: string, body?: unknown): Promise<T>;
    del<T = unknown>(path: string): Promise<T>;
  }

  export interface ChatLaunchOptions {
    message?: string;
    agent?: string;
    slotKey?: string;
    autoSend?: boolean;
    memoryMode?: "persistent" | "incognito" | "temporary";
    sessionFolder?: boolean;
  }

  export const APP_SDK_LEVEL: number | undefined;
  export function useAppApi(): AppApi;
  export function useAppEvents(event: string, callback: (data: unknown) => void): void;
  export function useAppInfo(): {
    name?: string;
    version?: string;
    active?: boolean;
  };
  export function useNotify(): (message: string, variant?: "info" | "success" | "error") => void;
  export function useChatLauncher(): {
    openChat?: (options: ChatLaunchOptions) => void;
    createChat?: (options: ChatLaunchOptions) => Promise<string>;
  };
}

declare module "@kirocrew/app-sdk/ui" {
  import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";

  export function PageHeader(props: {
    title: string;
    subtitle?: string;
    actions?: ReactNode;
  }): JSX.Element;

  export function Card(props: {
    children?: ReactNode;
    className?: string;
  }): JSX.Element;

  export function CardTitle(props: {
    children?: ReactNode;
    className?: string;
  }): JSX.Element;

  export function StatCard(props: {
    label: string;
    value: string | number;
    accent?: boolean;
    detail?: string;
  }): JSX.Element;

  export function Badge(props: {
    children?: ReactNode;
    variant?: "ok" | "warn" | "err" | "default";
    className?: string;
  }): JSX.Element;

  export function Btn(
    props: ButtonHTMLAttributes<HTMLButtonElement> & {
      variant?: "primary" | "secondary" | "ghost" | "danger";
      size?: "sm" | "md";
    },
  ): JSX.Element;

  export function Input(props: InputHTMLAttributes<HTMLInputElement>): JSX.Element;

  export function EmptyState(props: {
    icon?: ReactNode;
    title: string;
    description?: string;
  }): JSX.Element;

  export function ErrorNotice(props: {
    message: string;
    variant?: "inline" | "block";
    testId?: string;
  }): JSX.Element;
}
