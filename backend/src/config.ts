/** Runtime configuration, read only from environment variables (no defaults for secrets). */
export interface Config {
  tableName: string;
  region: string;
  /** Set for DynamoDB Local; undefined on real AWS. */
  dynamoEndpoint: string | undefined;
  /** Coordinator secret. Undefined/empty means every coordinator operation fails closed. */
  coordinatorKey: string | undefined;
  corsOrigin: string | undefined;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    tableName: env.TABLE_NAME ?? 'WarmRoute',
    region: env.AWS_REGION ?? 'us-east-1',
    dynamoEndpoint: env.DYNAMODB_ENDPOINT || undefined,
    coordinatorKey: env.COORDINATOR_KEY || undefined,
    corsOrigin: env.CORS_ORIGIN || undefined,
  };
}
