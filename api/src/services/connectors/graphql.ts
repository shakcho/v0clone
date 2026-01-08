import type { GraphQLConfig, DataSourceSchema, ParsedSchema, TypeSchema, PropertySchema } from '../../types';

interface GraphQLIntrospectionResult {
  data?: {
    __schema: GraphQLSchema;
  };
  errors?: Array<{ message: string }>;
}

interface GraphQLSchema {
  queryType?: { name: string };
  mutationType?: { name: string };
  subscriptionType?: { name: string };
  types: GraphQLType[];
}

interface GraphQLType {
  kind: string;
  name: string;
  description?: string;
  fields?: GraphQLField[];
  inputFields?: GraphQLInputField[];
  enumValues?: Array<{ name: string; description?: string }>;
  possibleTypes?: Array<{ name: string }>;
}

interface GraphQLField {
  name: string;
  description?: string;
  args?: GraphQLInputField[];
  type: GraphQLTypeRef;
}

interface GraphQLInputField {
  name: string;
  description?: string;
  type: GraphQLTypeRef;
  defaultValue?: string;
}

interface GraphQLTypeRef {
  kind: string;
  name?: string;
  ofType?: GraphQLTypeRef;
}

const INTROSPECTION_QUERY = `
  query IntrospectionQuery {
    __schema {
      queryType { name }
      mutationType { name }
      subscriptionType { name }
      types {
        kind
        name
        description
        fields(includeDeprecated: true) {
          name
          description
          args {
            name
            description
            type {
              kind
              name
              ofType {
                kind
                name
                ofType {
                  kind
                  name
                  ofType {
                    kind
                    name
                  }
                }
              }
            }
            defaultValue
          }
          type {
            kind
            name
            ofType {
              kind
              name
              ofType {
                kind
                name
                ofType {
                  kind
                  name
                }
              }
            }
          }
        }
        inputFields {
          name
          description
          type {
            kind
            name
            ofType {
              kind
              name
              ofType {
                kind
                name
              }
            }
          }
          defaultValue
        }
        enumValues(includeDeprecated: true) {
          name
          description
        }
        possibleTypes {
          name
        }
      }
    }
  }
`;

export async function introspectGraphQL(config: GraphQLConfig): Promise<DataSourceSchema> {
  let schemaContent = config.schemaContent;

  // If we have an endpoint, run introspection query
  if (config.endpoint && !schemaContent) {
    const response = await fetch(config.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...config.headers,
      },
      body: JSON.stringify({ query: INTROSPECTION_QUERY }),
    });

    if (!response.ok) {
      throw new Error(`Failed to introspect GraphQL endpoint: ${response.statusText}`);
    }

    const result = await response.json() as GraphQLIntrospectionResult;
    
    if (result.errors && result.errors.length > 0) {
      throw new Error(`GraphQL introspection errors: ${result.errors.map(e => e.message).join(', ')}`);
    }

    if (!result.data?.__schema) {
      throw new Error('Invalid introspection result');
    }

    schemaContent = JSON.stringify(result.data.__schema, null, 2);
    const parsed = parseIntrospectionResult(result.data.__schema);

    return {
      raw: schemaContent,
      parsed,
    };
  }

  // If we have a schema URL, fetch it
  if (config.schemaUrl && !schemaContent) {
    const response = await fetch(config.schemaUrl);
    if (!response.ok) {
      throw new Error(`Failed to fetch GraphQL schema from ${config.schemaUrl}: ${response.statusText}`);
    }
    schemaContent = await response.text();
  }

  if (!schemaContent) {
    throw new Error('No GraphQL schema or endpoint provided');
  }

  // Parse SDL schema
  const parsed = parseSDLSchema(schemaContent);

  return {
    raw: schemaContent,
    parsed,
  };
}

function parseIntrospectionResult(schema: GraphQLSchema): ParsedSchema {
  const types: TypeSchema[] = [];

  // Filter out built-in types
  const userTypes = schema.types.filter(
    (t) => !t.name.startsWith('__') && !['String', 'Int', 'Float', 'Boolean', 'ID'].includes(t.name)
  );

  for (const type of userTypes) {
    const typeSchema = convertGraphQLType(type);
    if (typeSchema) {
      types.push(typeSchema);
    }
  }

  return { types };
}

function convertGraphQLType(type: GraphQLType): TypeSchema | null {
  switch (type.kind) {
    case 'OBJECT':
    case 'INPUT_OBJECT': {
      const properties: Record<string, PropertySchema> = {};
      const fields = type.fields || type.inputFields || [];

      for (const field of fields) {
        properties[field.name] = {
          type: resolveTypeRef(field.type),
          nullable: field.type.kind !== 'NON_NULL',
          description: field.description,
        };
      }

      return {
        name: type.name,
        type: 'object',
        properties,
      };
    }

    case 'ENUM': {
      return {
        name: type.name,
        type: 'enum',
        enumValues: type.enumValues?.map((e) => e.name) || [],
      };
    }

    case 'INTERFACE':
    case 'UNION': {
      return {
        name: type.name,
        type: 'object',
        properties: {},
      };
    }

    default:
      return null;
  }
}

function resolveTypeRef(typeRef: GraphQLTypeRef): string {
  if (typeRef.name) {
    return typeRef.name;
  }

  if (typeRef.kind === 'NON_NULL' && typeRef.ofType) {
    return resolveTypeRef(typeRef.ofType);
  }

  if (typeRef.kind === 'LIST' && typeRef.ofType) {
    return `[${resolveTypeRef(typeRef.ofType)}]`;
  }

  return 'unknown';
}

function parseSDLSchema(sdl: string): ParsedSchema {
  // Basic SDL parsing - for full support, consider using graphql-js
  const types: TypeSchema[] = [];

  // Match type definitions
  const typeRegex = /type\s+(\w+)\s*(?:implements\s+[\w\s,&]+)?\s*\{([^}]+)\}/g;
  let match;

  while ((match = typeRegex.exec(sdl)) !== null) {
    const [, typeName, fieldsBlock] = match;
    const properties: Record<string, PropertySchema> = {};

    // Parse fields
    const fieldRegex = /(\w+)(?:\([^)]*\))?\s*:\s*(\[?\w+!?\]?!?)/g;
    let fieldMatch;

    while ((fieldMatch = fieldRegex.exec(fieldsBlock)) !== null) {
      const [, fieldName, fieldType] = fieldMatch;
      properties[fieldName] = {
        type: fieldType.replace(/[!\[\]]/g, ''),
        nullable: !fieldType.endsWith('!'),
      };
    }

    types.push({
      name: typeName,
      type: 'object',
      properties,
    });
  }

  // Match enum definitions
  const enumRegex = /enum\s+(\w+)\s*\{([^}]+)\}/g;

  while ((match = enumRegex.exec(sdl)) !== null) {
    const [, enumName, valuesBlock] = match;
    const enumValues = valuesBlock
      .split('\n')
      .map((v) => v.trim())
      .filter((v) => v && !v.startsWith('#'));

    types.push({
      name: enumName,
      type: 'enum',
      enumValues,
    });
  }

  // Match input definitions
  const inputRegex = /input\s+(\w+)\s*\{([^}]+)\}/g;

  while ((match = inputRegex.exec(sdl)) !== null) {
    const [, inputName, fieldsBlock] = match;
    const properties: Record<string, PropertySchema> = {};

    const fieldRegex = /(\w+)\s*:\s*(\[?\w+!?\]?!?)/g;
    let fieldMatch;

    while ((fieldMatch = fieldRegex.exec(fieldsBlock)) !== null) {
      const [, fieldName, fieldType] = fieldMatch;
      properties[fieldName] = {
        type: fieldType.replace(/[!\[\]]/g, ''),
        nullable: !fieldType.endsWith('!'),
      };
    }

    types.push({
      name: inputName,
      type: 'object',
      properties,
    });
  }

  return { types };
}

export function generateGraphQLSchemaDescription(schema: DataSourceSchema): string {
  const { parsed, raw } = schema;
  let description = '## GraphQL Schema\n\n';

  // Include raw SDL if available
  if (raw && !raw.startsWith('{')) {
    description += '### Schema Definition\n\n```graphql\n' + raw + '\n```\n\n';
  }

  if (parsed.types && parsed.types.length > 0) {
    description += '### Types\n\n';
    for (const type of parsed.types) {
      description += `#### ${type.name}\n`;
      description += `Kind: ${type.type}\n`;
      
      if (type.type === 'enum' && type.enumValues) {
        description += `Values: ${type.enumValues.join(', ')}\n`;
      }
      
      if (type.properties) {
        description += 'Fields:\n';
        for (const [fieldName, field] of Object.entries(type.properties)) {
          description += `- \`${fieldName}\`: ${field.type}${field.nullable ? '' : ' (required)'}\n`;
        }
      }
      description += '\n';
    }
  }

  return description;
}

