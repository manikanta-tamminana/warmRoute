import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { loadConfig } from '../config.js';
import { jsonLogger, type Ctx } from '../context.js';
import { createDocClient } from '../db.js';
import { handle, type Group } from '../router.js';

let ctx: Ctx | undefined;

/** On AWS the coordinator secret lives in SSM Parameter Store (SecureString); read once per container. */
async function resolveCoordinatorKey(): Promise<string | undefined> {
  const name = process.env.COORDINATOR_KEY_PARAM;
  if (process.env.COORDINATOR_KEY || !name) return process.env.COORDINATOR_KEY || undefined;
  try {
    const { SSMClient, GetParameterCommand } = await import('@aws-sdk/client-ssm');
    const res = await new SSMClient({}).send(new GetParameterCommand({ Name: name, WithDecryption: true }));
    return res.Parameter?.Value || undefined;
  } catch {
    return undefined; // fail closed: no secret => every coordinator operation is rejected
  }
}

const getCtx = async (): Promise<Ctx> => {
  if (ctx) return ctx;
  const config = loadConfig();
  const coordinatorKey = await resolveCoordinatorKey();
  return (ctx = { doc: createDocClient(config), config: { ...config, coordinatorKey }, now: () => new Date(), log: jsonLogger });
};

/** Adapts an API Gateway HTTP API (payload v2) event to the transport-independent router. */
export function makeHandler(groups: Group[]) {
  return async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> => {
    const headers: Record<string, string | undefined> = {};
    for (const [k, v] of Object.entries(event.headers ?? {})) headers[k.toLowerCase()] = v;
    const body = event.isBase64Encoded && event.body ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
    const res = await handle(
      await getCtx(),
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
