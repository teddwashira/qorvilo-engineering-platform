import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { EvilAreaChart } from "@/components/evilcharts/charts/recharts-area-chart";
import "./chart.css";

const chartConfig = {
  income: {
    label: "Income",
    colors: {
      light: ["#7658c8", "#456fd5"],
      dark: ["#b8a5ff", "#8baaff"]
    }
  },
  expenses: {
    label: "Expenses",
    colors: {
      light: ["#d95f56", "#e7a06c"],
      dark: ["#ff8291", "#ffa778"]
    }
  }
};

const moneyFormatter = new Intl.NumberFormat("en-KE", {
  style: "currency",
  currency: "KES",
  maximumFractionDigits: 0
});

const compactMoneyFormatter = new Intl.NumberFormat("en-KE", {
  notation: "compact",
  maximumFractionDigits: 1
});

function ChartEmptyState() {
  return (
    <div className="evil-chart-empty" role="status">
      <strong>No activity in this period</strong>
      <span>Add transactions to see your monthly cash flow.</span>
    </div>
  );
}

function FinancialActivityChart() {
  const [chartState, setChartState] = useState(
    () => window.qorviloChartState || { data: [], period: 6 }
  );

  useEffect(() => {
    const chart = document.getElementById("evil-chart-root")?.closest(".chart");
    chart?.classList.add("has-evilcharts");

    const updateChart = (event) => setChartState(event.detail);
    window.addEventListener("qorvilo:chart-data", updateChart);

    return () => {
      window.removeEventListener("qorvilo:chart-data", updateChart);
      chart?.classList.remove("has-evilcharts");
    };
  }, []);

  const hasActivity = chartState.data.some(
    (item) => item.income > 0 || item.expenses > 0
  );

  if (!hasActivity) return <ChartEmptyState />;

  return (
    <EvilAreaChart
      data={chartState.data}
      config={chartConfig}
      xDataKey="label"
      animationType="left-to-right"
      className="qorvilo-evil-area-chart"
      chartProps={{ margin: { top: 8, right: 12, bottom: 0, left: 0 } }}
    >
      <EvilAreaChart.Grid stroke="var(--border)" />
      <EvilAreaChart.XAxis
        dataKey="label"
        tick={{ fill: "var(--muted)", fontSize: 11 }}
      />
      <EvilAreaChart.YAxis
        width={64}
        tick={{ fill: "var(--muted)", fontSize: 10 }}
        tickFormatter={(value) => `KES ${compactMoneyFormatter.format(value)}`}
      />
      <EvilAreaChart.Tooltip
        formatter={(value, name) => (
          <div className="evil-chart-tooltip-row">
            <span>{chartConfig[name]?.label || name}</span>
            <strong>{moneyFormatter.format(value)}</strong>
          </div>
        )}
      />
      <EvilAreaChart.Area
        dataKey="income"
        variant="gradient"
        strokeVariant="solid"
      />
      <EvilAreaChart.Area
        dataKey="expenses"
        variant="gradient"
        strokeVariant="solid"
      />
      {chartState.period === 12 && (
        <EvilAreaChart.Brush height={42} showLabels={false} />
      )}
    </EvilAreaChart>
  );
}

const chartRoot = document.getElementById("evil-chart-root");

if (chartRoot) {
  createRoot(chartRoot).render(<FinancialActivityChart />);
}
