import ast
import json
import math

from http.server import BaseHTTPRequestHandler
from http.server import ThreadingHTTPServer


PORT = 8765

BINARY_OPERATORS = {
    ast.Add: lambda a, b: a + b,
    ast.Sub: lambda a, b: a - b,
    ast.Mult: lambda a, b: a * b,
    ast.Div: lambda a, b: a / b,
    ast.FloorDiv: lambda a, b: a // b,
    ast.Mod: lambda a, b: a % b,
    ast.Pow: lambda a, b: a ** b,
}

UNARY_OPERATORS = {
    ast.UAdd: lambda a: +a,
    ast.USub: lambda a: -a,
}

FUNCTIONS = {
    "sqrt": math.sqrt,
    "sin": math.sin,
    "cos": math.cos,
    "tan": math.tan,
    "log": math.log,
    "log10": math.log10,
    "abs": abs,
    "round": round,
    "min": min,
    "max": max,
}

CONSTANTS = {
    "pi": math.pi,
    "e": math.e,
}


def evaluate(node):
    if isinstance(node, ast.Expression):
        return evaluate(node.body)

    if isinstance(node, ast.Constant):
        if type(node.value) not in (int, float):
            raise ValueError("Only numeric values are allowed.")

        return node.value

    if isinstance(node, ast.Name):
        if node.id in CONSTANTS:
            return CONSTANTS[node.id]

        raise ValueError("Unknown mathematical constant.")

    if isinstance(node, ast.BinOp):
        operator = BINARY_OPERATORS.get(type(node.op))

        if operator is None:
            raise ValueError("Unsupported operator.")

        left = evaluate(node.left)
        right = evaluate(node.right)

        if isinstance(node.op, ast.Pow) and abs(right) > 100:
            raise ValueError("Exponent is too large.")

        result = operator(left, right)

        if isinstance(result, complex):
            raise ValueError("Complex results are not supported.")

        if abs(result) > 1e100:
            raise ValueError("Result is too large.")

        return result

    if isinstance(node, ast.UnaryOp):
        operator = UNARY_OPERATORS.get(type(node.op))

        if operator is None:
            raise ValueError("Unsupported unary operator.")

        return operator(evaluate(node.operand))

    if isinstance(node, ast.Call):
        if not isinstance(node.func, ast.Name):
            raise ValueError("Unsupported function.")

        function = FUNCTIONS.get(node.func.id)

        if function is None:
            raise ValueError("Function is not allowed.")

        if node.keywords:
            raise ValueError("Keyword arguments are not allowed.")

        arguments = [evaluate(arg) for arg in node.args]

        return function(*arguments)

    raise ValueError("Invalid mathematical expression.")


def calculate(expression):
    if not isinstance(expression, str):
        raise ValueError("Expression must be text.")

    if not expression.strip():
        raise ValueError("Expression cannot be empty.")

    if len(expression) > 200:
        raise ValueError("Expression is too long.")

    try:
        tree = ast.parse(expression, mode="eval")

        if len(list(ast.walk(tree))) > 50:
            raise ValueError("Expression is too complex.")

        result = evaluate(tree)

        if not isinstance(result, (int, float)):
            raise ValueError("Invalid result.")

        if not math.isfinite(result):
            raise ValueError("Result is not finite.")

        return str(result)

    except (SyntaxError, TypeError, ValueError, ZeroDivisionError, OverflowError) as error:
        raise ValueError(str(error))


class CalculatorHandler(BaseHTTPRequestHandler):

    def send_json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")

        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if self.path != "/calculate":
            return self.send_json(404, {
                "success": False,
                "error": "Endpoint not found."
            })

        try:
            length = int(self.headers.get("Content-Length", "0"))

            if length <= 0 or length > 4096:
                raise ValueError("Invalid request size.")

            payload = json.loads(
                self.rfile.read(length).decode("utf-8")
            )

            result = calculate(payload.get("expression"))

            self.send_json(200, {
                "success": True,
                "result": result
            })

        except (ValueError, json.JSONDecodeError, UnicodeDecodeError) as error:
            self.send_json(400, {
                "success": False,
                "error": str(error)
            })

    def log_message(self, format, *args):
        print("[Python Service]", format % args)


def main():
    server = ThreadingHTTPServer(
        ("127.0.0.1", PORT),
        CalculatorHandler
    )

    print("--------------------------------")
    print(" DA GARAGE PYTHON SERVICE")
    print("--------------------------------")
    print(f"Listening on 127.0.0.1:{PORT}")
    print("Calculator service: Online")
    print("--------------------------------")

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping Python service...")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
