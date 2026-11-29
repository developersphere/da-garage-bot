const { create, all } = require("mathjs");

const math = create(all);

const ALLOWED_SYMBOLS = new Set([
    "pi", "e",
    "sqrt", "sin", "cos", "tan",
    "log", "log10", "abs", "round",
    "min", "max"
]);

function calculate(expression) {
    if (typeof expression !== "string" || !expression.trim()) {
        throw new Error("Please provide a mathematical expression.");
    }

    if (expression.length > 200) {
        throw new Error("Expression is too long.");
    }

    const node = math.parse(expression);

    node.traverse((child) => {
        if (child.isSymbolNode) {
            if (!ALLOWED_SYMBOLS.has(child.name)) {
                throw new Error(`Unknown or unsupported symbol: ${child.name}`);
            }
        } else if (
            !child.isOperatorNode &&
            !child.isConstantNode &&
            !child.isParenthesisNode &&
            !child.isFunctionNode &&
            !child.isSymbolNode
        ) {
            throw new Error("Unsupported expression.");
        }

        if (child.isFunctionNode && !ALLOWED_SYMBOLS.has(child.fn.name)) {
            throw new Error("Unsupported calculator function.");
        }
    });

    const result = node.evaluate();

    if (typeof result !== "number" || !Number.isFinite(result)) {
        throw new Error("The result must be a finite number.");
    }

    return Number(result.toPrecision(12)).toString();
}

module.exports = { calculate };
