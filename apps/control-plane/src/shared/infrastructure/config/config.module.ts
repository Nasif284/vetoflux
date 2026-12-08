import { Global, Module, type DynamicModule } from "@nestjs/common";
import type { ControlPlaneConfig } from "./control-plane-config.ts";

export const CONFIG = Symbol("ControlPlaneConfig");

@Global()
@Module({})
export class ConfigModule {
  static forRoot(config: ControlPlaneConfig): DynamicModule {
    return {
      module: ConfigModule,
      providers: [{ provide: CONFIG, useValue: config }],
      exports: [CONFIG],
    };
  }
}
