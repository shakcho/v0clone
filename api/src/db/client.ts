import { Pool, PoolClient } from 'pg';

const connectionString = process.env.DATABASE_URL;

// Note: We can't use pino here because it may not be initialized yet during module loading
// and this is a bootstrap warning that happens before the server starts
if (!connectionString) {
  process.stderr.write('Warning: DATABASE_URL not set. Database operations will fail.\n');
}

// Create a connection pool for better performance
export const pool = new Pool({
  connectionString: connectionString || 'postgresql://postgres:postgres@localhost:54322/postgres',
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000,
});

// Custom error type for database errors
interface DbError {
  message: string;
  code?: string;
}

// Supabase-like interface for compatibility
export const supabase = {
  from: (table: string) => new QueryBuilder(table),
};

class QueryBuilder {
  private table: string;
  private selectColumns = '*';
  private whereConditions: Array<{ column: string; operator: string; value: unknown }> = [];
  private orderByColumn?: string;
  private orderDirection: 'ASC' | 'DESC' = 'ASC';
  private limitCount?: number;
  private offsetCount?: number;
  private insertData?: Record<string, unknown> | Record<string, unknown>[];
  private updateData?: Record<string, unknown>;
  private upsertData?: Record<string, unknown> | Record<string, unknown>[];
  private upsertConflictColumns?: string[];
  private isDelete = false;
  private isSingle = false;

  constructor(table: string) {
    this.table = table;
  }

  select(columns = '*') {
    this.selectColumns = columns;
    return this;
  }

  insert(data: Record<string, unknown> | Record<string, unknown>[]) {
    this.insertData = data;
    return this;
  }

  upsert(data: Record<string, unknown> | Record<string, unknown>[], options?: { onConflict?: string }) {
    this.upsertData = data;
    if (options?.onConflict) {
      this.upsertConflictColumns = options.onConflict.split(',').map(c => c.trim());
    }
    return this;
  }

  update(data: Record<string, unknown>) {
    this.updateData = data;
    return this;
  }

  delete() {
    this.isDelete = true;
    return this;
  }

  eq(column: string, value: unknown) {
    this.whereConditions.push({ column, operator: '=', value });
    return this;
  }

  in(column: string, values: unknown[]) {
    this.whereConditions.push({ column, operator: 'IN', value: values });
    return this;
  }

  lt(column: string, value: unknown) {
    this.whereConditions.push({ column, operator: '<', value });
    return this;
  }

  lte(column: string, value: unknown) {
    this.whereConditions.push({ column, operator: '<=', value });
    return this;
  }

  gt(column: string, value: unknown) {
    this.whereConditions.push({ column, operator: '>', value });
    return this;
  }

  gte(column: string, value: unknown) {
    this.whereConditions.push({ column, operator: '>=', value });
    return this;
  }

  neq(column: string, value: unknown) {
    this.whereConditions.push({ column, operator: '!=', value });
    return this;
  }

  order(column: string, options?: { ascending?: boolean }) {
    this.orderByColumn = column;
    this.orderDirection = options?.ascending === false ? 'DESC' : 'ASC';
    return this;
  }

  limit(count: number) {
    this.limitCount = count;
    return this;
  }

  // Range for pagination (start and end are inclusive, 0-indexed)
  range(start: number, end: number) {
    this.offsetCount = start;
    this.limitCount = end - start + 1;
    return this;
  }

  single() {
    this.isSingle = true;
    this.limitCount = 1;
    return this;
  }

  async execute(): Promise<{ data: unknown; error: DbError | null }> {
    let client: PoolClient | null = null;
    try {
      client = await pool.connect();
      
      if (this.insertData) {
        return await this.executeInsert(client);
      }
      if (this.upsertData) {
        return await this.executeUpsert(client);
      }
      if (this.updateData) {
        return await this.executeUpdate(client);
      }
      if (this.isDelete) {
        return await this.executeDelete(client);
      }
      return await this.executeSelect(client);
    } catch (error) {
      const err = error as Error & { code?: string };
      return { 
        data: null, 
        error: { 
          message: err.message || 'Database error',
          code: err.code 
        } 
      };
    } finally {
      if (client) {
        client.release();
      }
    }
  }

  private async executeSelect(client: PoolClient): Promise<{ data: unknown; error: DbError | null }> {
    let query = `SELECT ${this.selectColumns} FROM ${this.table}`;
    const values: unknown[] = [];

    if (this.whereConditions.length > 0) {
      const conditions = this.whereConditions.map((cond) => {
        if (cond.operator === 'IN') {
          const arr = cond.value as unknown[];
          const placeholders = arr.map((_, j) => `$${values.length + j + 1}`).join(', ');
          values.push(...arr);
          return `${cond.column} IN (${placeholders})`;
        }
        values.push(cond.value);
        return `${cond.column} ${cond.operator} $${values.length}`;
      });
      query += ` WHERE ${conditions.join(' AND ')}`;
    }

    if (this.orderByColumn) {
      query += ` ORDER BY ${this.orderByColumn} ${this.orderDirection}`;
    }

    if (this.limitCount) {
      query += ` LIMIT ${this.limitCount}`;
    }

    if (this.offsetCount) {
      query += ` OFFSET ${this.offsetCount}`;
    }

    const result = await client.query(query, values);
    const data = this.isSingle ? result.rows[0] || null : result.rows;
    
    if (this.isSingle && !result.rows[0]) {
      return { data: null, error: { code: 'PGRST116', message: 'Not found' } };
    }
    
    return { data, error: null };
  }

  private async executeInsert(client: PoolClient): Promise<{ data: unknown; error: DbError | null }> {
    const dataArray = Array.isArray(this.insertData) ? this.insertData : [this.insertData];
    const columns = Object.keys(dataArray[0]!);
    const values: unknown[] = [];
    
    const valuePlaceholders = dataArray.map((row, rowIndex) => {
      const rowPlaceholders = columns.map((col, colIndex) => {
        values.push(row[col]);
        return `$${rowIndex * columns.length + colIndex + 1}`;
      });
      return `(${rowPlaceholders.join(', ')})`;
    });

    const query = `INSERT INTO ${this.table} (${columns.join(', ')}) VALUES ${valuePlaceholders.join(', ')} RETURNING *`;
    const result = await client.query(query, values);
    const data = this.isSingle ? result.rows[0] : result.rows;
    return { data, error: null };
  }

  private async executeUpsert(client: PoolClient): Promise<{ data: unknown; error: DbError | null }> {
    const dataArray = Array.isArray(this.upsertData) ? this.upsertData : [this.upsertData];
    const columns = Object.keys(dataArray[0]!);
    const values: unknown[] = [];
    
    const valuePlaceholders = dataArray.map((row, rowIndex) => {
      const rowPlaceholders = columns.map((col, colIndex) => {
        values.push(row[col]);
        return `$${rowIndex * columns.length + colIndex + 1}`;
      });
      return `(${rowPlaceholders.join(', ')})`;
    });

    // Build ON CONFLICT clause
    const conflictColumns = this.upsertConflictColumns || ['id'];
    const updateColumns = columns.filter(c => !conflictColumns.includes(c));
    
    let conflictAction = 'DO NOTHING';
    if (updateColumns.length > 0) {
      const updateClause = updateColumns.map(col => `${col} = EXCLUDED.${col}`).join(', ');
      conflictAction = `DO UPDATE SET ${updateClause}`;
    }

    const query = `INSERT INTO ${this.table} (${columns.join(', ')}) VALUES ${valuePlaceholders.join(', ')} ON CONFLICT (${conflictColumns.join(', ')}) ${conflictAction} RETURNING *`;
    const result = await client.query(query, values);
    const data = this.isSingle ? result.rows[0] : result.rows;
    return { data, error: null };
  }

  private async executeUpdate(client: PoolClient): Promise<{ data: unknown; error: DbError | null }> {
    const columns = Object.keys(this.updateData!);
    const values: unknown[] = [];
    
    const setClause = columns.map((col, i) => {
      values.push(this.updateData![col]);
      return `${col} = $${i + 1}`;
    }).join(', ');

    let query = `UPDATE ${this.table} SET ${setClause}`;

    if (this.whereConditions.length > 0) {
      const conditions = this.whereConditions.map((cond) => {
        values.push(cond.value);
        return `${cond.column} ${cond.operator} $${values.length}`;
      });
      query += ` WHERE ${conditions.join(' AND ')}`;
    }

    query += ' RETURNING *';
    const result = await client.query(query, values);
    const data = this.isSingle ? result.rows[0] || null : result.rows;
    
    if (this.isSingle && !result.rows[0]) {
      return { data: null, error: { code: 'PGRST116', message: 'Not found' } };
    }
    
    return { data, error: null };
  }

  private async executeDelete(client: PoolClient): Promise<{ data: unknown; error: DbError | null }> {
    const values: unknown[] = [];
    let query = `DELETE FROM ${this.table}`;

    if (this.whereConditions.length > 0) {
      const conditions = this.whereConditions.map((cond) => {
        values.push(cond.value);
        return `${cond.column} ${cond.operator} $${values.length}`;
      });
      query += ` WHERE ${conditions.join(' AND ')}`;
    }

    await client.query(query, values);
    return { data: null, error: null };
  }

  // Thenable interface for await support
  then<TResult1 = { data: unknown; error: DbError | null }, TResult2 = never>(
    onfulfilled?: ((value: { data: unknown; error: DbError | null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }
}

export default supabase;
