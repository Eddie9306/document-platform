import {
  applyDecorators,
  UseGuards,
  UseFilters,
  UseInterceptors,
} from "@nestjs/common";
import { SignInRequired, WorkspaceGuard } from "../identity/workspace.guard";
import { WorkspaceSnapshotInterceptor } from "./workspace-snapshot.interceptor";

export function WorkspacePage() {
  return applyDecorators(
    UseFilters(SignInRequired),
    UseGuards(WorkspaceGuard),
    UseInterceptors(WorkspaceSnapshotInterceptor),
  );
}
