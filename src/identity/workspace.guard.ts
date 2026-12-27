import {
  ArgumentsHost,
  CanActivate,
  Catch,
  ExceptionFilter,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Request, Response } from "express";
import { IdentityService, WorkspaceAccess } from "./identity.service";

export interface WorkspaceRequest extends Request {
  access: WorkspaceAccess;
}

@Injectable()
export class WorkspaceGuard implements CanActivate {
  constructor(private readonly identity: IdentityService) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<WorkspaceRequest>();
    req.access = await this.identity.access(req);
    return true;
  }
}

@Catch(UnauthorizedException)
export class SignInRequired implements ExceptionFilter {
  catch(_error: UnauthorizedException, host: ArgumentsHost) {
    const req = host.switchToHttp().getRequest<Request>();
    const res = host.switchToHttp().getResponse<Response>();
    if (req.get("HX-Request"))
      return res.set("HX-Redirect", "/login").status(401).end();
    if (req.method === "GET" && req.accepts("html"))
      return res.redirect(303, "/login");
    return res.sendStatus(401);
  }
}
