import { useId, useState } from "react";
import { BarChart3, Table2 } from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import type { CountItem } from "@/lib/recruitingApi";

// Every chart here plots a single series, so each uses one color (the brand chart hue) and
// needs no legend: the card title names what is plotted. Text always uses text tokens.
const SERIES = "var(--chart-1)";
const GRID = "var(--border)";
const AXIS_TEXT = { fill: "var(--muted-foreground)", fontSize: 11 };

interface ChartCardProps {
  title: string;
  description: string;
  data: CountItem[];
  labelHeader: string;
  children: React.ReactNode;
}

function ChartTooltip({
  active,
  payload,
  label,
  unit,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ value?: unknown }>;
  label?: unknown;
  unit: string;
}) {
  if (!active || !payload?.length) return null;
  const value = Number(payload[0]?.value ?? 0);
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-md">
      <p className="font-semibold text-foreground">{String(label)}</p>
      <p className="mt-0.5 flex items-center gap-1.5 text-muted-foreground">
        <span className="inline-block h-2 w-2 rounded-full" style={{ background: SERIES }} />
        {value.toLocaleString()} {value === 1 ? unit.replace(/s$/, "") : unit}
      </p>
    </div>
  );
}

/** Card with a chart, an empty state and an accessible table view of the same data. */
function ChartCard({ title, description, data, labelHeader, children }: ChartCardProps) {
  const [showTable, setShowTable] = useState(false);
  const headingId = useId();
  const empty = data.every((item) => item.count === 0);

  return (
    <section className="toon flex min-w-0 flex-col p-4 sm:p-5" aria-labelledby={headingId}>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={headingId} className="font-display text-base font-bold">
            {title}
          </h3>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
        {!empty && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setShowTable((value) => !value)}
            aria-pressed={showTable}
            aria-label={showTable ? `Show ${title} as a chart` : `Show ${title} as a table`}
          >
            {showTable ? <BarChart3 /> : <Table2 />}
            {showTable ? "Chart" : "Table"}
          </Button>
        )}
      </div>
      {empty ? (
        <div className="flex h-56 items-center justify-center rounded-lg border border-dashed border-border text-sm text-muted-foreground">
          No data for the current filters
        </div>
      ) : showTable ? (
        <div className="max-h-64 overflow-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-secondary text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">{labelHeader}</th>
                <th className="px-3 py-2 text-right font-medium">Count</th>
              </tr>
            </thead>
            <tbody>
              {data.map((item) => (
                <tr key={item.label} className="border-t border-border">
                  <td className="px-3 py-1.5">{item.label}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{item.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="h-64 w-full">{children}</div>
      )}
    </section>
  );
}

export function ColumnChart({
  title,
  description,
  data,
  unit = "candidates",
  labelHeader = "Category",
}: {
  title: string;
  description: string;
  data: CountItem[];
  unit?: string;
  labelHeader?: string;
}) {
  return (
    <ChartCard title={title} description={description} data={data} labelHeader={labelHeader}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          margin={{ top: 8, right: 8, bottom: 0, left: -16 }}
          barCategoryGap="20%"
        >
          <CartesianGrid vertical={false} stroke={GRID} strokeWidth={1} />
          <XAxis
            dataKey="label"
            tick={AXIS_TEXT}
            tickLine={false}
            axisLine={{ stroke: GRID }}
            interval={0}
            angle={data.length > 6 ? -30 : 0}
            textAnchor={data.length > 6 ? "end" : "middle"}
            height={data.length > 6 ? 56 : 30}
          />
          <YAxis allowDecimals={false} tick={AXIS_TEXT} tickLine={false} axisLine={false} />
          <Tooltip
            cursor={{ fill: "var(--secondary)", opacity: 0.6 }}
            content={(props) => (
              <ChartTooltip
                active={props.active}
                payload={props.payload}
                label={props.label}
                unit={unit}
              />
            )}
          />
          <Bar dataKey="count" fill={SERIES} radius={[4, 4, 0, 0]} maxBarSize={24} />
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

export function RankedBarChart({
  title,
  description,
  data,
  unit = "candidates",
  labelHeader = "Category",
}: {
  title: string;
  description: string;
  data: CountItem[];
  unit?: string;
  labelHeader?: string;
}) {
  return (
    <ChartCard title={title} description={description} data={data} labelHeader={labelHeader}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          layout="vertical"
          margin={{ top: 4, right: 24, bottom: 0, left: 8 }}
          barCategoryGap="22%"
        >
          <CartesianGrid horizontal={false} stroke={GRID} strokeWidth={1} />
          <XAxis
            type="number"
            allowDecimals={false}
            tick={AXIS_TEXT}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            type="category"
            dataKey="label"
            interval={0}
            width={110}
            tick={AXIS_TEXT}
            tickLine={false}
            axisLine={{ stroke: GRID }}
          />
          <Tooltip
            cursor={{ fill: "var(--secondary)", opacity: 0.6 }}
            content={(props) => (
              <ChartTooltip
                active={props.active}
                payload={props.payload}
                label={props.label}
                unit={unit}
              />
            )}
          />
          <Bar dataKey="count" fill={SERIES} radius={[0, 4, 4, 0]} maxBarSize={20} />
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

export function TrendChart({
  title,
  description,
  data,
  unit = "uploads",
}: {
  title: string;
  description: string;
  data: CountItem[];
  unit?: string;
}) {
  const gradientId = useId().replace(/:/g, "");
  const formatted = data.map((item) => ({
    ...item,
    label: new Date(`${item.label}T00:00:00`).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    }),
  }));
  return (
    <ChartCard title={title} description={description} data={formatted} labelHeader="Day">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={formatted} margin={{ top: 8, right: 12, bottom: 0, left: -16 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={SERIES} stopOpacity={0.12} />
              <stop offset="100%" stopColor={SERIES} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke={GRID} strokeWidth={1} />
          <XAxis
            dataKey="label"
            tick={AXIS_TEXT}
            tickLine={false}
            axisLine={{ stroke: GRID }}
            interval="preserveStartEnd"
            minTickGap={24}
          />
          <YAxis allowDecimals={false} tick={AXIS_TEXT} tickLine={false} axisLine={false} />
          <Tooltip
            cursor={{ stroke: "var(--muted-foreground)", strokeWidth: 1 }}
            content={(props) => (
              <ChartTooltip
                active={props.active}
                payload={props.payload}
                label={props.label}
                unit={unit}
              />
            )}
          />
          <Area
            type="monotone"
            dataKey="count"
            stroke={SERIES}
            strokeWidth={2}
            fill={`url(#${gradientId})`}
            activeDot={{ r: 5, stroke: "var(--card)", strokeWidth: 2, fill: SERIES }}
            dot={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}
