import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { loadConfig } from '../config.js';
import { jsonLogger, type Ctx } from '../context.js';
import { createDocClient } from '../db.js';
import { handle, type Group } from '../router.js';

let ctx: Ctx | undefined;
const getCtx = (): Ctx => {
  const config = loadConfig();
  return (ctx ??= { doc: createDocClient(config), config, now: () => new Date(), log: jsonLogger });
};

/** Adapts an API Gateway HTTP API (payload v2) event to the transport-independent router. */
export function makeHandler(groups: Group[]) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> => {
    const headers: Record<string, string | undefined> = {};
    for (const [k, v] of Object.entries(event.headers ?? {})) headers[k.toLowerCase()] = v;
    const body = event.isBase64Encoded && event.body ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
    const res = await handle(
      getCtx(),
      { method: event.requestContext.http.method, path: event.rawPath, headers, query: event.queryStringParameters ?? {}, body },
      groups,
    );
    return {
      statusCode: res.status,
      headers: { 'content-type': 'application/json' },
      ...(res.body === undefined ? {} : { body: JSON.stringify(res.body) }),
    };
  };
}
