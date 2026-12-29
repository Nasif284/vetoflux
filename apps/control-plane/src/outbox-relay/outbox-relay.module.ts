import { Module, type DynamicModule } from "@nestjs/common";
import type { Logger } from "@vetoflux/logger";
import { EventRelayModule } from "../modules/event-relay/event-relay.module.ts";
import type { OutboxRelayConfig } from "../shared/infrastructure/config/outbox-relay-config.ts";
import { LoggerModule } from "../shared/infrastructure/logging/logger.module.ts";

@Module({})
export class OutboxRelayModule {
  static forRoot(config: OutboxRelayConfig, logger: Logger): DynamicModule {
    return {
      module: OutboxRelayModule,
      imports: [LoggerModule.forRoot(logger), EventRelayModule.register({ config })],
    };
  }
}
