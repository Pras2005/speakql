import sqlglot
from sqlglot import exp, parse_one
from typing import Optional, List, Set


def extract_explain_inner_sql(expression: exp.Command) -> str:
    """Extracts the unquoted inner SQL from a sqlglot EXPLAIN Command node."""
    inner = expression.expression
    if inner is None:
        return ""
    if isinstance(inner, exp.Literal):
        return str(inner.this).strip()
    return str(inner).strip()


def validate_sql_safety(sql: str, dialect: str = "postgres") -> Optional[str]:
    """
    Validates SQL safety using AST parsing via sqlglot.
    Blocks multi-statements, non-read-only operations, and dangerous DDL.
    """
    normalized_sql = sql.strip()
    if not normalized_sql:
        return "SQL query is empty"

    try:
        # sqlglot.transpile(sql, read=dialect) could also be used to check syntax
        expressions = sqlglot.parse(normalized_sql, read=dialect)
        if len(expressions) > 1:
            return "Only single-statement SQL queries are allowed"
        
        expression = expressions[0]
        if not expression:
            return "Invalid SQL statement"

        # Check for non-read-only top-level operations
        # Allowed: Select, Show, Describe, With, and EXPLAIN wrapping a safe read query
        allowed_types = (exp.Select, exp.Show, exp.Describe, exp.With)
        if not isinstance(expression, allowed_types):
            if isinstance(expression, exp.Command) and str(expression.this).upper() == "EXPLAIN":
                inner_sql = extract_explain_inner_sql(expression)
                if not inner_sql:
                    return "EXPLAIN statement is missing an inner SQL query"
                return validate_sql_safety(inner_sql, dialect=dialect)
            return f"Operation type '{type(expression).__name__}' is not allowed. Only read-only queries are permitted."

        # Recursively check for dangerous sub-expressions (e.g., in subqueries or CTEs)
        dangerous_types = (
            exp.Insert, exp.Update, exp.Delete, exp.TruncateTable, exp.Drop, exp.Alter,
            exp.Create, exp.Grant, exp.Revoke
        )
        for node in expression.find_all(dangerous_types):
            return f"Destructive operation '{type(node).__name__}' detected and blocked."

    except sqlglot.errors.ParseError as e:
        return f"SQL Syntax Error: {str(e)}"
    except Exception as e:
        return f"SQL Validation Error: {str(e)}"

    return None

def extract_tables(sql: str, dialect: str = "postgres") -> Set[str]:
    """
    Extracts all table names referenced in the SQL query.
    """
    tables = set()
    try:
        for expression in sqlglot.parse(sql, read=dialect):
            if not expression:
                continue
            if isinstance(expression, exp.Command) and str(expression.this).upper() == "EXPLAIN":
                inner_sql = extract_explain_inner_sql(expression)
                if inner_sql:
                    tables.update(extract_tables(inner_sql, dialect=dialect))
                continue
            for table in expression.find_all(exp.Table):
                # Format as schema.table if schema exists
                table_name = table.name
                if table.args.get("db"):
                    table_name = f"{table.args['db'].name}.{table_name}"
                tables.add(table_name)
    except Exception:
        pass
    return tables
