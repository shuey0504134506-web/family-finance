export {};
declare global {
  interface Window {
    desktopCaspion?: import('../../src/features/banking/BankPilotStore').BankPilotFile;
    desktopStore?: {
      read(name: string): Promise<string | null>;
      write(name: string, text: string): Promise<void>;
      remove(name: string): Promise<void>;
      onCloseRequest(handler: () => Promise<void>): () => void;
      where(): Promise<string>;
    };
    desktopFiles?: {
      pick(accept: string, multiple: boolean, language: 'he' | 'en'): Promise<{ name: string; data: Uint8Array }[]>;
    };
  }
}
