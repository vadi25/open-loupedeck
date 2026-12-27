declare module 'loupedeck' {
  export const HAPTIC: Record<string, number>;
  export function discover(args?: Record<string, any>): Promise<any>;
  export class LoupedeckDevice {
    static list(opts?: any): Promise<any[]>;
    constructor(opts?: any);
  }
  export class LoupedeckLive extends LoupedeckDevice {}
  export class LoupedeckLiveS extends LoupedeckDevice {}
  export class LoupedeckCT extends LoupedeckDevice {}
  export class LoupedeckCTv2 extends LoupedeckDevice {}
  export class RazerStreamController extends LoupedeckDevice {}
  export class RazerStreamControllerX extends LoupedeckDevice {}
}
