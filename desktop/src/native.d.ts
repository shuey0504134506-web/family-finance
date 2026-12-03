export {};
declare global {
  interface Window {
    desktopStore?: {
      read(name: string): Promise<string | null>;
      write(name: string, text: string): Promise<void>;
      remove(name: string): Promise<void>;
      where(): Promise<string>;
    };
    desktopFiles?: {
      pick(accept: string, multiple: boolean, language: 'he' | 'en'): Promise<{ name: string; data: Uint8Array }[]>;
    };
  }
}
