import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export function YearNav({ year, base, years }: { year: number; base: string; years: number[] }) {
  return (
    <div className="flex gap-1" role="group" aria-label="Year of income">
      {years.map((y) => (
        <Link key={y} href={`${base}?year=${y}`} className={buttonVariants({ size: "sm", variant: y === year ? "default" : "outline" })}>{y}</Link>
      ))}
    </div>
  );
}

export function taxYears(current: number) {
  return [current - 1, current, current + 1];
}
