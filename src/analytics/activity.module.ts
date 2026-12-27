import { Module } from "@nestjs/common";
import { PrismaModule } from "../infrastructure/database/prisma.module";
import { EmailModule } from "../infrastructure/email/email.module";
import { ActivityService } from "./activity.service";
@Module({
  imports: [PrismaModule, EmailModule],
  providers: [ActivityService],
  exports: [ActivityService],
})
export class ActivityModule {}
