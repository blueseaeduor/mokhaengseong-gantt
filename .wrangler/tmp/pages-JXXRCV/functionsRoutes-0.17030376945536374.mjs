import { onRequest as __api_account___path___js_onRequest } from "/home/claude/mokhaengseong-gantt/functions/api/account/[[path]].js"
import { onRequest as __api_hub___path___js_onRequest } from "/home/claude/mokhaengseong-gantt/functions/api/hub/[[path]].js"

export const routes = [
    {
      routePath: "/api/account/:path*",
      mountPath: "/api/account",
      method: "",
      middlewares: [],
      modules: [__api_account___path___js_onRequest],
    },
  {
      routePath: "/api/hub/:path*",
      mountPath: "/api/hub",
      method: "",
      middlewares: [],
      modules: [__api_hub___path___js_onRequest],
    },
  ]