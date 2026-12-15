
/**
 * QORVILO Smart Lifestyle Recommendations
 * Affordability Engine v0.2
 */

const CATEGORY_ALLOCATIONS = {
  restaurants: 0.10,
  groceries: 0.25,
  hotels: 0.05,
  apartments: 0.40,
  schools: 0.20
};

function evaluateAffordability({
  monthlyIncome,
  monthlyExpenses,
  monthlySavingsTarget = 0,
  plannedCost,
  currency = "KES"
}) {
  const values = {
    monthlyIncome,
    monthlyExpenses,
    monthlySavingsTarget,
    plannedCost
  };

  for (const [name, value] of Object.entries(values)) {
    if (
      typeof value !== "number" ||
      !Number.isFinite(value) ||
      value < 0
    ) {
      throw new Error(`${name} must be a valid non-negative number.`);
    }
  }

  if (monthlyIncome === 0) {
    return {
      success: true,
      assessed: false,
      message: "Affordability cannot be assessed without monthly income.",
      currency
    };
  }

  const availableMonthlyAmount = Math.max(
    0,
    monthlyIncome - monthlyExpenses - monthlySavingsTarget
  );

  const canAfford = plannedCost <= availableMonthlyAmount;

  return {
    success: true,
    assessed: true,
    currency,
    monthlyIncome,
    monthlyExpenses,
    monthlySavingsTarget,
    availableMonthlyAmount,
    plannedCost,
    canAfford,
    status: canAfford ? "within_budget" : "over_budget",
    message: canAfford
      ? "This purchase fits within the calculated available amount."
      : "This purchase exceeds the calculated available amount."
  };
}

function suggestCategoryBudgets({
  monthlyIncome,
  monthlyExpenses,
  monthlySavingsTarget = 0,
  customBudgets = {},
  currency = "KES"
}) {
  const values = {
    monthlyIncome,
    monthlyExpenses,
    monthlySavingsTarget
  };

  for (const [name, value] of Object.entries(values)) {
    if (
      typeof value !== "number" ||
      !Number.isFinite(value) ||
      value < 0
    ) {
      throw new Error(`${name} must be a valid non-negative number.`);
    }
  }

  if (
    !customBudgets ||
    typeof customBudgets !== "object" ||
    Array.isArray(customBudgets)
  ) {
    throw new Error("customBudgets must be an object.");
  }

  const availableMonthlyAmount = Math.max(
    0,
    monthlyIncome - monthlyExpenses - monthlySavingsTarget
  );

  const budgets = {};

  for (const [category, percentage] of Object.entries(CATEGORY_ALLOCATIONS)) {
    const suggestedAmount = Math.round(
      availableMonthlyAmount * percentage
    );

    const customAmount = customBudgets[category];

    if (
      customAmount !== undefined &&
      (
        typeof customAmount !== "number" ||
        !Number.isFinite(customAmount) ||
        customAmount < 0
      )
    ) {
      throw new Error(`Invalid custom budget for ${category}.`);
    }

    budgets[category] = {
      suggestedAmount,
      budgetAmount: customAmount ?? suggestedAmount,
      source: customAmount === undefined ? "suggested" : "user_defined",
      currency
    };
  }

  const totalCategoryBudgets = Object.values(budgets)
    .reduce((total, item) => total + item.budgetAmount, 0);

  return {
    success: true,
    currency,
    availableMonthlyAmount,
    budgets,
    totalCategoryBudgets,
    exceedsAvailableAmount:
      totalCategoryBudgets > availableMonthlyAmount
  };
}

const VISIT_FREQUENCIES = {
  once_weekly: 1,
  twice_weekly: 2,
  three_times_weekly: 3,
  daily: 7,
  monthly: 1 / 4.345
};

function calculateVisitCosts({
  estimatedCost,
  visitFrequency = "once_weekly"
}) {
  if (
    typeof estimatedCost !== "number" ||
    !Number.isFinite(estimatedCost) ||
    estimatedCost < 0
  ) {
    return {
      assessed: false,
      message: "Business pricing is not verified.",
      costPerVisit: null,
      estimatedMonthlyCost: null,
      visitFrequency
    };
  }

  const weeklyVisits = VISIT_FREQUENCIES[visitFrequency];

  if (weeklyVisits === undefined) {
    throw new Error("Invalid visit frequency.");
  }

  return {
    assessed: true,
    costPerVisit: estimatedCost,
    visitFrequency,
    estimatedMonthlyCost: Math.round(
      estimatedCost * weeklyVisits * 4.345
    )
  };
}


module.exports = {
  evaluateAffordability,
  suggestCategoryBudgets
};
