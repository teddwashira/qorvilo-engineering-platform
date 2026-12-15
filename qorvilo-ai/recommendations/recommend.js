
/**
 * QORVILO Smart Lifestyle Recommendations
 * Intelligent Recommendation Engine v0.4
 */

const {
  evaluateAffordability,
  suggestCategoryBudgets
} = require("./affordability");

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

function scoreAffordability(place) {
  if (!place.affordability.assessed) return 50;

  if (place.affordability.fitsCategoryBudget) return 100;

  if (place.affordability.canAfford) return 70;

  return 20;
}

function scoreDistance(distance) {
  if (
    typeof distance !== "number" ||
    !Number.isFinite(distance) ||
    distance < 0
  ) return 50;

  if (distance <= 500) return 100;
  if (distance <= 1000) return 90;
  if (distance <= 2000) return 75;
  if (distance <= 5000) return 55;
  if (distance <= 10000) return 30;

  return 10;
}

function scoreRating(rating, reviews) {
  if (
    typeof rating !== "number" ||
    !Number.isFinite(rating) ||
    rating < 0 ||
    rating > 5
  ) return 50;

  const reviewConfidence =
    typeof reviews === "number" && reviews >= 100 ? 1 :
    typeof reviews === "number" && reviews >= 20 ? 0.8 :
    typeof reviews === "number" && reviews > 0 ? 0.6 : 0.4;

  return Math.round(
    ((rating / 5) * 100) * reviewConfidence +
    50 * (1 - reviewConfidence)
  );
}

function scorePreferences(place, preferences) {
  if (!Array.isArray(preferences) || !preferences.length) {
    return 50;
  }

  const text = [
    place.name,
    place.category,
    place.address,
    place.description
  ].filter(Boolean).join(" ").toLowerCase();

  const matches = preferences.filter(preference =>
    text.includes(String(preference).toLowerCase())
  );

  return Math.round(
    (matches.length / preferences.length) * 100
  );
}
// Rough per-person KES assumptions, NOT verified menu prices
const RESTAURANT_PRICE_RANGES = {
  PRICE_LEVEL_INEXPENSIVE: [300, 800],
  PRICE_LEVEL_MODERATE: [800, 2000],
  PRICE_LEVEL_EXPENSIVE: [2000, 3500],
  PRICE_LEVEL_VERY_EXPENSIVE: [3500, 6000]
};

function estimatePrice(place, category, limit, income) {
  const range = RESTAURANT_PRICE_RANGES[place.googlePlaces?.priceLevel];
  if (category !== "restaurants" || !range) return null;

  const [low, high] = range;
  let fit = null; // stays null without income history

  if (income > 0) {
    fit = high <= limit ? "likely_fits" :
      low > limit ? "likely_exceeds" : "may_fit";
  }

  return { low, high, fit };
}
function generateRecommendations({
  financialData,
  places,
  savingsTarget = 0,
  customBudgets = {},
  category = "restaurants",
  preferences = [],
  visitFrequency = "once_weekly"
}) {
  if (!financialData || typeof financialData !== "object") {
    throw new Error("Valid financial data is required.");
  }

  if (!Array.isArray(places)) {
    throw new Error("Places must be an array.");
  }

  const income = Number(financialData.totalIncome);
  const expenses = Number(financialData.totalExpenses);

  if (
    !Number.isFinite(income) ||
    !Number.isFinite(expenses) ||
    income < 0 ||
    expenses < 0
  ) {
    throw new Error("Invalid financial information.");
  }

  if (VISIT_FREQUENCIES[visitFrequency] === undefined) {
    throw new Error("Invalid visit frequency.");
  }

  const currency = financialData.currency || "KES";

  const budgetResult = suggestCategoryBudgets({
    monthlyIncome: income,
    monthlyExpenses: expenses,
    monthlySavingsTarget: savingsTarget,
    customBudgets,
    currency
  });

  const categoryBudget = budgetResult.budgets[category];

  if (!categoryBudget) {
    throw new Error("Unsupported recommendation category.");
  }

  const recommendations = places.map(place => {
    const priceKnown =
      typeof place.estimatedCost === "number" &&
      Number.isFinite(place.estimatedCost) &&
      place.estimatedCost >= 0;

    let affordability = {
      assessed: false,
      status: "price_unknown",
      canAfford: null,
      message: "Price information is unavailable."
    };

    if (priceKnown) {
      affordability = evaluateAffordability({
        monthlyIncome: income,
        monthlyExpenses: expenses,
        monthlySavingsTarget: savingsTarget,
        plannedCost: place.estimatedCost,
        currency
      });
    }

    const fitsCategoryBudget = priceKnown
      ? place.estimatedCost <= categoryBudget.budgetAmount
      : null;

    const oneTimeAffordability = {
      ...affordability,
      categoryBudget: categoryBudget.budgetAmount,
      fitsCategoryBudget,
      currency
    };

    const regularVisitCosts = calculateVisitCosts({
      estimatedCost: priceKnown ? place.estimatedCost : null,
      visitFrequency
    });

    const monthlyVisitCost =
      regularVisitCosts.estimatedMonthlyCost;

    const regularVisitAffordability =
      regularVisitCosts.assessed
        ? {
            assessed: true,
            status:
              monthlyVisitCost <= categoryBudget.budgetAmount
                ? "within_category_budget"
                : "exceeds_category_budget",
            canAfford:
              monthlyVisitCost <= categoryBudget.budgetAmount,
            estimatedMonthlyCost: monthlyVisitCost,
            categoryBudget: categoryBudget.budgetAmount,
            currency
          }
        : {
            assessed: false,
            status: "price_unknown",
            canAfford: null,
            estimatedMonthlyCost: null,
            categoryBudget: categoryBudget.budgetAmount,
            currency
          };

    const enrichedPlace = {
      ...place,
      affordability: oneTimeAffordability,
      oneTimeAffordability,
      regularVisitCosts,
      regularVisitAffordability
    };

    const scores = {
      affordability: scoreAffordability(enrichedPlace),
      distance: scoreDistance(place.distance),
            rating: scoreRating(
        place.googlePlaces?.rating ?? place.rating,
        place.googlePlaces?.ratingCount ?? place.reviewCount
      ),
      preferences: scorePreferences(place, preferences),
      recurringCost:
        regularVisitAffordability.assessed
          ? regularVisitAffordability.canAfford ? 100 : 20
          : 50
    };

    // Weighted recommendation score.
    const totalScore = Math.round(
      scores.affordability * 0.35 +
      scores.distance * 0.20 +
      scores.rating * 0.20 +
      scores.preferences * 0.10 +
      scores.recurringCost * 0.15
    );

    const reasons = [];

    if (scores.affordability >= 70) {
      reasons.push("Good one-time affordability");
    }

    if (scores.distance >= 75) {
      reasons.push("Convenient location");
    }

    if (scores.rating >= 75) {
      reasons.push("Strong customer rating");
    }

    if (scores.preferences > 50) {
      reasons.push("Matches your interests");
    }

    if (scores.recurringCost >= 75) {
      reasons.push("Suitable for regular visits");
    }

    return {
      ...enrichedPlace,
      recommendationScore: totalScore,
      recommendationScores: scores,
      recommendationReasons: reasons,
      priceEstimate: estimatePrice(
        place,
        category,
        Math.min(categoryBudget.budgetAmount, budgetResult.availableMonthlyAmount),
        income
      ),    
      affordabilityVerified: priceKnown,
      recommendationWarnings: priceKnown
        ? []
        : ["Price unknown: affordability has not been checked"],
      recommendationLevel:
        totalScore >= 80 ? "excellent_match" :
        totalScore >= 65 ? "good_match" :
        totalScore >= 45 ? "moderate_match" :
        "low_match"
    };
  });

  recommendations.sort(
    (a, b) =>
      b.recommendationScore - a.recommendationScore
  );

  return {
    success: true,
    engineVersion: "0.4",
    currency,
    category,
    availableMonthlyAmount:
      budgetResult.availableMonthlyAmount,
    categoryBudget,
    totalCategoryBudgets:
      budgetResult.totalCategoryBudgets,
    exceedsAvailableAmount:
      budgetResult.exceedsAvailableAmount,
    recommendationCount: recommendations.length,
    recommendations
  };
}

module.exports = {
  generateRecommendations,
  calculateVisitCosts
};
