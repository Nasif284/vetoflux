import { Module, type DynamicModule } from "@nestjs/common";
import type { Logger } from "@vetoflux/logger";
import { ConfigPublishModule } from "../modules/config-publish/config-publish.module.ts";
import type { ConfigPublisherConfig } from "../shared/infrastructure/config/config-publisher-config.ts";
import { LoggerModule } from "../shared/infrastructure/logging/logger.module.ts";

@Module({})
export class ConfigPublisherModule {
  static forRoot(config: ConfigPublisherConfig, logger: Logger): DynamicModule {
    return {
      module: ConfigPublisherModule,
      imports: [LoggerModule.forRoot(logger), ConfigPublishModule.register({ config })],
    };
  }
}
