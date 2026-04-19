import { useState, useEffect, useCallback } from "react";
import {
  Dumbbell,
  Plus,
  Trophy,
  TrendingUp,
  BarChart2,
  Trash2,
  User,
  FlameIcon,
  CheckCircle2,
  Info,
} from "lucide-react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useBreadcrumbs } from "../context/BreadcrumbContext";
import { cn } from "../lib/utils";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface WorkoutSet {
  id: string;
  muscleGroup: string;
  exercise: string;
  weight: number;
  reps: number;
  rpe: number;
  date: string;
}

interface Profile {
  bodyweightKg: number;
  proteinMultiplier: number; // g per kg, Henselmans recommends 1.6–2.2
  unitSystem: "metric" | "imperial";
}

// ---------------------------------------------------------------------------
// Constants — Bayesian Bodybuilding (Menno Henselmans) reference volumes
// ---------------------------------------------------------------------------

const MUSCLE_GROUPS = [
  "Chest",
  "Back",
  "Shoulders",
  "Biceps",
  "Triceps",
  "Quads",
  "Hamstrings",
  "Glutes",
  "Calves",
  "Core",
] as const;

type MuscleGroup = (typeof MUSCLE_GROUPS)[number];

// MEV = Minimum Effective Volume, MAV = Maximum Adaptive Volume
// Based on Henselmans' Bayesian Bodybuilding weekly set recommendations
const VOLUME_TARGETS: Record<MuscleGroup, { mev: number; mav: number; mrv: number }> = {
  Chest:       { mev: 6,  mav: 14, mrv: 22 },
  Back:        { mev: 8,  mav: 16, mrv: 25 },
  Shoulders:   { mev: 6,  mav: 14, mrv: 20 },
  Biceps:      { mev: 4,  mav: 10, mrv: 20 },
  Triceps:     { mev: 4,  mav: 10, mrv: 20 },
  Quads:       { mev: 6,  mav: 14, mrv: 20 },
  Hamstrings:  { mev: 4,  mav: 10, mrv: 16 },
  Glutes:      { mev: 4,  mav: 12, mrv: 20 },
  Calves:      { mev: 6,  mav: 14, mrv: 24 },
  Core:        { mev: 4,  mav: 8,  mrv: 16 },
};

const EXERCISES_BY_MUSCLE: Record<MuscleGroup, string[]> = {
  Chest:       ["Bench Press", "Incline Bench Press", "Cable Fly", "Dips", "Push-up"],
  Back:        ["Deadlift", "Barbell Row", "Pull-up", "Lat Pulldown", "Cable Row", "Face Pull"],
  Shoulders:   ["Overhead Press", "Lateral Raise", "Rear Delt Fly", "Upright Row"],
  Biceps:      ["Barbell Curl", "Incline DB Curl", "Cable Curl", "Hammer Curl"],
  Triceps:     ["Skull Crusher", "Tricep Pushdown", "Close-Grip Bench", "Overhead Extension"],
  Quads:       ["Squat", "Leg Press", "Hack Squat", "Leg Extension", "Bulgarian Split Squat"],
  Hamstrings:  ["Romanian Deadlift", "Leg Curl", "Nordic Curl", "Stiff-Leg Deadlift"],
  Glutes:      ["Hip Thrust", "Sumo Deadlift", "Glute Bridge", "Cable Kickback"],
  Calves:      ["Standing Calf Raise", "Seated Calf Raise", "Donkey Calf Raise"],
  Core:        ["Ab Wheel", "Cable Crunch", "Plank", "Hanging Leg Raise", "Decline Sit-up"],
};

const ALL_EXERCISES = Object.values(EXERCISES_BY_MUSCLE).flat();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function startOfWeek(): string {
  const d = new Date();
  d.setDate(d.getDate() - d.getDay());
  return d.toISOString().slice(0, 10);
}

/** Epley formula — Henselmans' preferred e1RM estimation */
function e1rm(weight: number, reps: number): number {
  if (reps === 1) return weight;
  return Math.round(weight * (1 + 0.0333 * reps));
}

function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function saveToStorage<T>(key: string, value: T): void {
  localStorage.setItem(key, JSON.stringify(value));
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function SectionHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="mb-4">
      <h2 className="text-sm font-semibold">{title}</h2>
      {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
    </div>
  );
}

function StatCard({
  icon: Icon,
  value,
  label,
  sub,
}: {
  icon: React.ElementType;
  value: string | number;
  label: string;
  sub?: string;
}) {
  return (
    <div className="border border-border rounded-lg px-4 py-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-2xl font-semibold tabular-nums">{value}</p>
          <p className="text-xs text-muted-foreground mt-0.5">{label}</p>
          {sub && <p className="text-[10px] text-muted-foreground/60 mt-0.5">{sub}</p>}
        </div>
        <Icon className="h-4 w-4 text-muted-foreground/40 mt-1 shrink-0" />
      </div>
    </div>
  );
}

function RpeLabel({ rpe }: { rpe: number }) {
  const color =
    rpe <= 6 ? "text-emerald-600" : rpe <= 8 ? "text-amber-500" : "text-red-500";
  return <span className={cn("tabular-nums font-medium", color)}>RPE {rpe}</span>;
}

function VolumeBar({
  muscle,
  sets,
}: {
  muscle: MuscleGroup;
  sets: number;
}) {
  const { mev, mav, mrv } = VOLUME_TARGETS[muscle];
  const pct = Math.min((sets / mrv) * 100, 100);
  const barColor =
    sets < mev
      ? "bg-muted-foreground/30"
      : sets <= mav
        ? "bg-emerald-500"
        : sets <= mrv
          ? "bg-amber-500"
          : "bg-red-500";
  const zone =
    sets < mev ? "Below MEV" : sets <= mav ? "MEV–MAV ✓" : sets <= mrv ? "MAV–MRV" : "Above MRV";
  const zoneTone =
    sets < mev
      ? "secondary"
      : sets <= mav
        ? "default"
        : sets <= mrv
          ? "secondary"
          : "destructive";

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium">{muscle}</span>
        <div className="flex items-center gap-2">
          <span className="tabular-nums text-muted-foreground">{sets} sets</span>
          <Badge variant={zoneTone as "default" | "secondary" | "destructive"} className="text-[10px] py-0 h-4">
            {zone}
          </Badge>
        </div>
      </div>
      <div className="h-2 w-full bg-muted/40 rounded-full overflow-hidden">
        <div className={cn("h-full rounded-full transition-all", barColor)} style={{ width: `${pct}%` }} />
      </div>
      <div className="flex justify-between text-[10px] text-muted-foreground/50">
        <span>MEV {mev}</span>
        <span>MAV {mav}</span>
        <span>MRV {mrv}</span>
      </div>
    </div>
  );
}

function ProgressionChart({
  sets,
  exercise,
}: {
  sets: WorkoutSet[];
  exercise: string;
}) {
  const filtered = sets
    .filter((s) => s.exercise === exercise)
    .sort((a, b) => a.date.localeCompare(b.date));

  if (filtered.length < 2) {
    return (
      <p className="text-xs text-muted-foreground py-6 text-center">
        Log at least 2 sessions to see progression.
      </p>
    );
  }

  const points = filtered.map((s) => ({ date: s.date, e1: e1rm(s.weight, s.reps) }));
  const maxE1 = Math.max(...points.map((p) => p.e1), 1);
  const minE1 = Math.min(...points.map((p) => p.e1));
  const range = maxE1 - minE1 || 1;

  const latest = points[points.length - 1].e1;
  const first = points[0].e1;
  const change = latest - first;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-4 text-xs">
        <span>
          <span className="text-muted-foreground">e1RM: </span>
          <span className="font-semibold">{latest} kg</span>
        </span>
        <span className={cn("font-medium", change >= 0 ? "text-emerald-600" : "text-red-500")}>
          {change >= 0 ? "+" : ""}{change} kg total
        </span>
      </div>
      <div className="flex items-end gap-1 h-24">
        {points.map((p, i) => {
          const heightPct = 20 + ((p.e1 - minE1) / range) * 80;
          const isLatest = i === points.length - 1;
          return (
            <div
              key={`${p.date}-${i}`}
              className="flex-1 flex flex-col justify-end"
              title={`${p.date}: e1RM ${p.e1} kg`}
            >
              <div
                className={cn(
                  "rounded-t-sm transition-all",
                  isLatest ? "bg-primary" : "bg-primary/30"
                )}
                style={{ height: `${heightPct}%` }}
              />
            </div>
          );
        })}
      </div>
      <p className="text-[10px] text-muted-foreground">
        Estimated 1RM via Epley formula (Henselmans recommended)
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Log Tab
// ---------------------------------------------------------------------------

function LogTab({
  sets,
  onAdd,
  onDelete,
}: {
  sets: WorkoutSet[];
  onAdd: (s: WorkoutSet) => void;
  onDelete: (id: string) => void;
}) {
  const [muscle, setMuscle] = useState<MuscleGroup>("Chest");
  const [exercise, setExercise] = useState(EXERCISES_BY_MUSCLE["Chest"][0]);
  const [weight, setWeight] = useState("60");
  const [reps, setReps] = useState("8");
  const [rpe, setRpe] = useState("7");

  const todaySets = sets.filter((s) => s.date === today());

  function handleMuscleChange(m: string) {
    const mg = m as MuscleGroup;
    setMuscle(mg);
    setExercise(EXERCISES_BY_MUSCLE[mg][0]);
  }

  function handleAdd() {
    const w = parseFloat(weight);
    const r = parseInt(reps, 10);
    const rpeVal = parseFloat(rpe);
    if (!w || !r || !rpeVal) return;
    onAdd({
      id: uid(),
      muscleGroup: muscle,
      exercise,
      weight: w,
      reps: r,
      rpe: rpeVal,
      date: today(),
    });
  }

  return (
    <div className="space-y-6">
      <div className="border border-border rounded-lg p-4 space-y-4">
        <SectionHeader
          title="Log a Set"
          subtitle="Record each working set with weight, reps, and RPE"
        />

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label className="text-xs">Muscle Group</Label>
            <Select value={muscle} onValueChange={handleMuscleChange}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MUSCLE_GROUPS.map((mg) => (
                  <SelectItem key={mg} value={mg} className="text-xs">
                    {mg}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs">Exercise</Label>
            <Select value={exercise} onValueChange={setExercise}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EXERCISES_BY_MUSCLE[muscle].map((ex) => (
                  <SelectItem key={ex} value={ex} className="text-xs">
                    {ex}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className="space-y-1.5">
            <Label className="text-xs">Weight (kg)</Label>
            <Input
              type="number"
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
              className="h-8 text-xs"
              min={0}
              step={2.5}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Reps</Label>
            <Input
              type="number"
              value={reps}
              onChange={(e) => setReps(e.target.value)}
              className="h-8 text-xs"
              min={1}
              max={30}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">
              RPE{" "}
              <span className="text-muted-foreground/60">(1–10)</span>
            </Label>
            <Input
              type="number"
              value={rpe}
              onChange={(e) => setRpe(e.target.value)}
              className="h-8 text-xs"
              min={1}
              max={10}
              step={0.5}
            />
          </div>
        </div>

        <div className="flex items-center justify-between text-xs text-muted-foreground bg-muted/30 rounded px-3 py-2">
          <span>
            e1RM:{" "}
            <span className="font-medium text-foreground">
              {weight && reps ? e1rm(parseFloat(weight), parseInt(reps, 10)) : "—"} kg
            </span>
          </span>
          <span>
            RPE target:{" "}
            <span className="font-medium text-foreground">{rpe || "—"}</span>
          </span>
        </div>

        <Button size="sm" onClick={handleAdd} className="w-full">
          <Plus className="h-3.5 w-3.5 mr-1.5" />
          Log Set
        </Button>
      </div>

      {todaySets.length > 0 && (
        <div className="space-y-2">
          <SectionHeader title={`Today's Sets (${todaySets.length})`} />
          <div className="space-y-1.5">
            {todaySets.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between border border-border rounded-md px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-medium truncate">{s.exercise}</span>
                  <span className="text-muted-foreground shrink-0">
                    {s.weight} kg × {s.reps}
                  </span>
                  <RpeLabel rpe={s.rpe} />
                </div>
                <button
                  onClick={() => onDelete(s.id)}
                  className="ml-2 text-muted-foreground/50 hover:text-destructive transition-colors shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {todaySets.length === 0 && (
        <div className="text-center py-10 text-xs text-muted-foreground">
          No sets logged today. Start your session above.
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Volume Tab
// ---------------------------------------------------------------------------

function VolumeTab({ sets }: { sets: WorkoutSet[] }) {
  const weekStart = startOfWeek();
  const weekSets = sets.filter((s) => s.date >= weekStart);

  const volumeByMuscle: Record<string, number> = {};
  for (const s of weekSets) {
    volumeByMuscle[s.muscleGroup] = (volumeByMuscle[s.muscleGroup] ?? 0) + 1;
  }

  return (
    <div className="space-y-6">
      <div className="border border-border rounded-lg p-4">
        <SectionHeader
          title="Weekly Volume"
          subtitle="Sets per muscle group this week vs. Bayesian Bodybuilding targets"
        />
        <div className="space-y-4">
          {MUSCLE_GROUPS.map((mg) => (
            <VolumeBar key={mg} muscle={mg} sets={volumeByMuscle[mg] ?? 0} />
          ))}
        </div>
      </div>

      <div className="border border-border rounded-lg p-4 space-y-2 text-xs text-muted-foreground">
        <div className="flex items-center gap-1.5 font-medium text-foreground">
          <Info className="h-3.5 w-3.5" />
          Henselmans Volume Zones
        </div>
        <ul className="space-y-1 ml-5 list-disc">
          <li><span className="font-medium">MEV</span> — Minimum Effective Volume: fewest sets that produce gains</li>
          <li><span className="font-medium">MAV</span> — Maximum Adaptive Volume: optimal range for hypertrophy</li>
          <li><span className="font-medium">MRV</span> — Maximum Recoverable Volume: upper limit before overtraining</li>
        </ul>
        <p className="mt-2">
          Bayesian Bodybuilding recommends staying within the MEV–MAV range for most mesocycles, only approaching MRV during peak phases.
        </p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Progress Tab
// ---------------------------------------------------------------------------

function ProgressTab({ sets }: { sets: WorkoutSet[] }) {
  const usedExercises = [...new Set(sets.map((s) => s.exercise))];
  const [selected, setSelected] = useState(usedExercises[0] ?? ALL_EXERCISES[0]);

  const prs = usedExercises
    .map((ex) => {
      const exSets = sets.filter((s) => s.exercise === ex);
      const best = exSets.reduce(
        (max, s) => {
          const val = e1rm(s.weight, s.reps);
          return val > max.e1rm ? { ...s, e1rm: val } : max;
        },
        { e1rm: 0, weight: 0, reps: 0, date: "" } as WorkoutSet & { e1rm: number }
      );
      return { exercise: ex, e1rm: best.e1rm, weight: best.weight, reps: best.reps, date: best.date };
    })
    .sort((a, b) => b.e1rm - a.e1rm);

  return (
    <div className="space-y-6">
      <div className="border border-border rounded-lg p-4 space-y-4">
        <SectionHeader
          title="Progressive Overload"
          subtitle="Estimated 1RM over time — the core of Bayesian Bodybuilding"
        />
        <div className="space-y-2">
          <Label className="text-xs">Exercise</Label>
          <Select
            value={selected}
            onValueChange={setSelected}
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(usedExercises.length > 0 ? usedExercises : ALL_EXERCISES).map((ex) => (
                <SelectItem key={ex} value={ex} className="text-xs">
                  {ex}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <ProgressionChart sets={sets} exercise={selected} />
      </div>

      {prs.length > 0 && (
        <div className="border border-border rounded-lg p-4 space-y-3">
          <SectionHeader title="Personal Records (e1RM)" />
          <div className="space-y-1.5">
            {prs.slice(0, 10).map((pr, i) => (
              <div
                key={pr.exercise}
                className="flex items-center justify-between text-xs border-b border-border/50 pb-1.5 last:border-0 last:pb-0"
              >
                <div className="flex items-center gap-2">
                  {i === 0 && <Trophy className="h-3.5 w-3.5 text-amber-500 shrink-0" />}
                  {i !== 0 && (
                    <span className="w-3.5 text-center text-muted-foreground/50 text-[10px]">
                      {i + 1}
                    </span>
                  )}
                  <span className="font-medium">{pr.exercise}</span>
                </div>
                <div className="flex items-center gap-3 text-muted-foreground">
                  <span>
                    {pr.weight} kg × {pr.reps}
                  </span>
                  <span className="font-semibold text-foreground tabular-nums">
                    {pr.e1rm} kg e1RM
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Profile Tab
// ---------------------------------------------------------------------------

function ProfileTab({
  profile,
  onChange,
  totalSets,
  totalWorkoutDays,
}: {
  profile: Profile;
  onChange: (p: Profile) => void;
  totalSets: number;
  totalWorkoutDays: number;
}) {
  const [bw, setBw] = useState(String(profile.bodyweightKg));
  const [mult, setMult] = useState(String(profile.proteinMultiplier));

  function handleSave() {
    const bwVal = parseFloat(bw);
    const mVal = parseFloat(mult);
    if (!bwVal || !mVal) return;
    onChange({
      bodyweightKg: bwVal,
      proteinMultiplier: Math.max(1.6, Math.min(2.2, mVal)),
      unitSystem: profile.unitSystem,
    });
  }

  const proteinTarget = Math.round(profile.bodyweightKg * profile.proteinMultiplier);

  return (
    <div className="space-y-6">
      <div className="border border-border rounded-lg p-4 space-y-4">
        <SectionHeader title="Your Profile" subtitle="Used to calculate protein targets (Henselmans: 1.6–2.2 g/kg)" />

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label className="text-xs">Bodyweight (kg)</Label>
            <Input
              type="number"
              value={bw}
              onChange={(e) => setBw(e.target.value)}
              className="h-8 text-xs"
              min={30}
              max={250}
              step={0.5}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">
              Protein (g/kg){" "}
              <span className="text-muted-foreground/60">1.6–2.2</span>
            </Label>
            <Input
              type="number"
              value={mult}
              onChange={(e) => setMult(e.target.value)}
              className="h-8 text-xs"
              min={1.6}
              max={2.2}
              step={0.1}
            />
          </div>
        </div>

        <Button size="sm" variant="outline" onClick={handleSave} className="w-full">
          <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
          Save Profile
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <StatCard
          icon={FlameIcon}
          value={`${proteinTarget}g`}
          label="Daily Protein Target"
          sub={`${profile.proteinMultiplier} g/kg × ${profile.bodyweightKg} kg`}
        />
        <StatCard
          icon={Dumbbell}
          value={totalSets}
          label="Total Sets Logged"
          sub={`${totalWorkoutDays} training days`}
        />
      </div>

      <div className="border border-border rounded-lg p-4 space-y-2 text-xs text-muted-foreground">
        <div className="flex items-center gap-1.5 font-medium text-foreground">
          <Info className="h-3.5 w-3.5" />
          Bayesian Bodybuilding — Key Principles
        </div>
        <ul className="ml-5 list-disc space-y-1">
          <li>Protein: <strong>1.6–2.2 g/kg</strong> body weight daily</li>
          <li>Train each muscle <strong>2–4× per week</strong> for optimal frequency</li>
          <li>Use <strong>RPE 7–9</strong> on working sets — avoid going to failure every set</li>
          <li>Progressive overload: aim for <strong>small e1RM gains</strong> each session</li>
          <li>Stay in <strong>MEV–MAV range</strong> for sustainable hypertrophy</li>
          <li>Prioritize <strong>compound movements</strong> for efficiency</li>
        </ul>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main Page
// ---------------------------------------------------------------------------

export function FitnessTracker() {
  const { setBreadcrumbs } = useBreadcrumbs();

  const [sets, setSets] = useState<WorkoutSet[]>(() =>
    loadFromStorage<WorkoutSet[]>("fitness.sets", [])
  );
  const [profile, setProfile] = useState<Profile>(() =>
    loadFromStorage<Profile>("fitness.profile", {
      bodyweightKg: 80,
      proteinMultiplier: 1.8,
      unitSystem: "metric",
    })
  );

  useEffect(() => {
    setBreadcrumbs([{ label: "Fitness Tracker" }]);
  }, [setBreadcrumbs]);

  useEffect(() => {
    saveToStorage("fitness.sets", sets);
  }, [sets]);

  useEffect(() => {
    saveToStorage("fitness.profile", profile);
  }, [profile]);

  const addSet = useCallback((s: WorkoutSet) => {
    setSets((prev) => [s, ...prev]);
  }, []);

  const deleteSet = useCallback((id: string) => {
    setSets((prev) => prev.filter((s) => s.id !== id));
  }, []);

  const weekStart = startOfWeek();
  const weekSets = sets.filter((s) => s.date >= weekStart);
  const todaySets = sets.filter((s) => s.date === today());
  const trainingDays = new Set(sets.map((s) => s.date)).size;

  const weeklyVolumeByMuscle: Record<string, number> = {};
  for (const s of weekSets) {
    weeklyVolumeByMuscle[s.muscleGroup] = (weeklyVolumeByMuscle[s.muscleGroup] ?? 0) + 1;
  }
  const musclesInRange = Object.entries(weeklyVolumeByMuscle).filter(([mg, count]) => {
    const t = VOLUME_TARGETS[mg as MuscleGroup];
    return t && count >= t.mev && count <= t.mav;
  }).length;

  return (
    <div className="space-y-4 max-w-2xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-base font-semibold flex items-center gap-2">
            <Dumbbell className="h-4 w-4" />
            Henselmans Fitness Tracker
          </h1>
          <p className="text-xs text-muted-foreground">
            Bayesian Bodybuilding — evidence-based gains tracking
          </p>
        </div>
      </div>

      {/* Summary row */}
      <div className="grid grid-cols-4 gap-3">
        <StatCard
          icon={Dumbbell}
          value={todaySets.length}
          label="Sets Today"
        />
        <StatCard
          icon={BarChart2}
          value={weekSets.length}
          label="Sets This Week"
        />
        <StatCard
          icon={CheckCircle2}
          value={musclesInRange}
          label="Muscles On Target"
          sub="MEV–MAV zone"
        />
        <StatCard
          icon={TrendingUp}
          value={trainingDays}
          label="Training Days"
          sub="all time"
        />
      </div>

      <Tabs defaultValue="log">
        <TabsList className="h-8">
          <TabsTrigger value="log" className="text-xs h-7">
            <Plus className="h-3 w-3 mr-1" />
            Log
          </TabsTrigger>
          <TabsTrigger value="volume" className="text-xs h-7">
            <BarChart2 className="h-3 w-3 mr-1" />
            Volume
          </TabsTrigger>
          <TabsTrigger value="progress" className="text-xs h-7">
            <TrendingUp className="h-3 w-3 mr-1" />
            Progress
          </TabsTrigger>
          <TabsTrigger value="profile" className="text-xs h-7">
            <User className="h-3 w-3 mr-1" />
            Profile
          </TabsTrigger>
        </TabsList>

        <TabsContent value="log" className="mt-4">
          <LogTab sets={sets} onAdd={addSet} onDelete={deleteSet} />
        </TabsContent>

        <TabsContent value="volume" className="mt-4">
          <VolumeTab sets={sets} />
        </TabsContent>

        <TabsContent value="progress" className="mt-4">
          <ProgressTab sets={sets} />
        </TabsContent>

        <TabsContent value="profile" className="mt-4">
          <ProfileTab
            profile={profile}
            onChange={setProfile}
            totalSets={sets.length}
            totalWorkoutDays={trainingDays}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
