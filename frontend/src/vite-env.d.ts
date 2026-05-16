/// <reference types="vite/client" />

declare module "milsymbol" {
  interface SymbolOptions {
    size?: number;
    frame?: boolean;
    fill?: boolean;
    icon?: boolean;
    civilian?: boolean;
    colorMode?: string | object;
    [key: string]: unknown;
  }
  class Symbol {
    constructor(sidc: string, options?: SymbolOptions);
    asSVG(): string;
    asCanvas(): HTMLCanvasElement;
    getSize(): { width: number; height: number };
    isValid(): boolean;
  }
  const milsymbol: { Symbol: typeof Symbol };
  export default milsymbol;
}
