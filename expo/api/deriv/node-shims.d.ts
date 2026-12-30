declare module "node:buffer" {
  export class Buffer extends Uint8Array {
    static from(value: string | Uint8Array | ArrayBuffer, encoding?: string): Buffer;
    toString(encoding?: string): string;
  }
}
declare module "node:crypto" {
  export const webcrypto: {
    getRandomValues<T extends Uint8Array>(array: T): T;
    subtle: {
      digest(algorithm: string, data: Uint8Array): Promise<ArrayBuffer>;
      importKey(format: string, keyData: ArrayBuffer | Uint8Array, algorithm: string | Record<string, unknown>, extractable: boolean, keyUsages: string[]): Promise<any>;
      encrypt(algorithm: any, key: any, data: Uint8Array): Promise<ArrayBuffer>;
      decrypt(algorithm: any, key: any, data: Uint8Array): Promise<ArrayBuffer>;
    };
  };
}
