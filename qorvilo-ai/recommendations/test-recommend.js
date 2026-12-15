const { generateRecommendations } = require("./recommend");

const result = generateRecommendations({
  // Made-up figures, only for testing
  financialData: { totalIncome: 100000, totalExpenses: 60000, currency: "KES" },
  savingsTarget: 10000,
  category: "restaurants",
  visitFrequency: "once_weekly",
  places: [
    { name: "Google Shape", distance: 400, googlePlaces: { rating: 4.6, ratingCount: 6102 } },
    { name: "Cheap Nearby", estimatedCost: 500, distance: 400, rating: 4.5, reviewCount: 200 },
    { name: "Expensive Far", estimatedCost: 50000, distance: 12000, rating: 4.5, reviewCount: 200 },
    { name: "Unknown Details" }
  ]
});

console.log("Engine version:", result.engineVersion);
console.log("Category budget:", result.categoryBudget);

for (const place of result.recommendations) {
  console.log("\n" + place.name);
  console.log("Score:", place.recommendationScore, place.recommendationLevel);
  console.log("Breakdown:", place.recommendationScores);
  console.log("Reasons:", place.recommendationReasons);
  console.log("Warnings:", place.recommendationWarnings);
}