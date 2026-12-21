// Worker script (docs/0009-deployment.md decision 1, docs/0010-google-drive.md decision 3).
// run_worker_first sends /api/* here. Cloudflare also calls this script for a request
// that matches no asset and is not a page navigation; that goes back to the assets,
// which answer with 404.html.

import { handleApi, type Env } from "./auth.ts";

interface WorkerEnv extends Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

const worker = {
  fetch(request: Request, env: WorkerEnv): Promise<Response> {
    if (new URL(request.url).pathname.startsWith("/api/")) {
      return handleApi(request, env, (input, init) => fetch(input, init));
    }
    return env.ASSETS.fetch(request);
  },
};

export default worker;
