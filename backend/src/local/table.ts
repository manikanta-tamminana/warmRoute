import { CreateTableCommand, DescribeTableCommand, DeleteTableCommand, DynamoDBClient, ResourceNotFoundException } from '@aws-sdk/client-dynamodb';
import type { Config } from '../config.js';

/**
 * Creates the single table on DynamoDB Local. Refuses to run against anything but a local
 * endpoint, so this can never create or delete a table in a real AWS account.
 * The key schema must match infra/template.yaml (a test checks for drift).
 */
export const TABLE_DEFINITION = (name: string) => ({
  TableName: name,
  BillingMode: 'PAY_PER_REQUEST' as const,
  AttributeDefinitions: ['PK', 'SK', 'GSI1PK', 'GSI1SK', 'GSI2PK', 'GSI2SK'].map((n) => ({ AttributeName: n, AttributeType: 'S' as const })),
  KeySchema: [
    { AttributeName: 'PK', KeyType: 'HASH' as const },
    { AttributeName: 'SK', KeyType: 'RANGE' as const },
  ],
  GlobalSecondaryIndexes: ['GSI1', 'GSI2'].map((n) => ({
    IndexName: n,
    KeySchema: [
      { AttributeName: `${n}PK`, KeyType: 'HASH' as const },
      { AttributeName: `${n}SK`, KeyType: 'RANGE' as const },
    ],
    Projection: { ProjectionType: 'ALL' as const },
  })),
});

export function assertLocal(config: Config): void {
  const ep = config.dynamoEndpoint ?? '';
  if (!/^https?:\/\/(localhost|127\.0\.0\.1|warmroute-ddb)(:\d+)?/.test(ep))
    throw new Error('Refusing to manage tables: DYNAMODB_ENDPOINT is not a local DynamoDB endpoint');
}

function client(config: Config) {
  return new DynamoDBClient({ region: config.region, endpoint: config.dynamoEndpoint, credentials: { accessKeyId: 'local', secretAccessKey: 'local' } });
}

export async function ensureTable(config: Config, opts: { reset?: boolean } = {}): Promise<void> {
  assertLocal(config);
  const c = client(config);
  try {
    if (opts.reset) await c.send(new DeleteTableCommand({ TableName: config.tableName })).catch((e) => { if (!(e instanceof ResourceNotFoundException)) throw e; });
    await c.send(new DescribeTableCommand({ TableName: config.tableName }));
  } catch (e) {
    if (!(e instanceof ResourceNotFoundException)) throw e;
    await c.send(new CreateTableCommand(TABLE_DEFINITION(config.tableName)));
  }
}
