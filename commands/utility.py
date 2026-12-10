import ast
import operator

from discord.ext import commands


OPERATORS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
    ast.Pow: operator.pow,
    ast.UAdd: operator.pos,
    ast.USub: operator.neg,
}


def calculate(node):
    if isinstance(node, ast.Expression):
        return calculate(node.body)

    if isinstance(node, ast.Constant) and type(node.value) in (int, float):
        return node.value

    if isinstance(node, ast.BinOp) and type(node.op) in OPERATORS:
        left = calculate(node.left)
        right = calculate(node.right)

        if isinstance(node.op, ast.Pow) and abs(right) > 100:
            raise ValueError("Exponent is too large.")

        result = OPERATORS[type(node.op)](left, right)

        if isinstance(result, (int, float)) and abs(result) > 10**100:
            raise ValueError("Result is too large.")

        return result

    if isinstance(node, ast.UnaryOp) and type(node.op) in OPERATORS:
        return OPERATORS[type(node.op)](calculate(node.operand))

    raise ValueError("Unsupported expression.")


class Utility(commands.Cog):
    def __init__(self, bot):
        self.bot = bot

    @commands.hybrid_command(name="calc", description="Calculate a mathematical expression.")
    async def calc(self, ctx, *, expression: str):
        if len(expression) > 100:
            return await ctx.send("Expression is too long.")

        try:
            tree = ast.parse(expression, mode="eval")
            result = calculate(tree)

            if isinstance(result, float):
                result = f"{result:.10g}"

            await ctx.send(
                f"**Expression:** `{expression}`\n**Result:** `{result}`"
            )
        except (ValueError, SyntaxError, ZeroDivisionError, OverflowError) as error:
            await ctx.send(f"Could not calculate that expression: {error}")


async def setup(bot):
    await bot.add_cog(Utility(bot))
