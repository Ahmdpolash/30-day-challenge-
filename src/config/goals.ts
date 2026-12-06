import type { DailyEntry, GoalCategory, PrayerId } from "@/types/journal";

export const PRAYERS: { id: PrayerId; label: string }[] = [
  { id: "fajr", label: "Fajr" },
  { id: "dhuhr", label: "Dhuhr" },
  { id: "asr", label: "Asr" },
  { id: "maghrib", label: "Maghrib" },
  { id: "isha", label: "Isha" },
];

export const DEFAULT_GOALS: GoalCategory[] = [
  {
    id: "spiritual",
    title: "Spiritual Discipline",
    hasPrayers: true,
    tasks: [
      { id: "prayed_on_time", label: "Prayed on time" },
      { id: "tahajjud", label: "Tahajjud prayer" },
      { id: "read_quran", label: "Read the Quran" },
    ],
  },
  {
    id: "health",
    title: "Physical Health & Diet",
    tasks: [
      { id: "healthy_diet", label: "Healthy & nutritious meals" },
      { id: "enough_water", label: "Drank enough water" },
      { id: "healthy_weight_gain", label: "Focused on healthy weight gain" },
    ],
  },
  {
    id: "exercise",
    title: "Exercise",
    tasks: [
      {
        id: "exercise_30_min",
        label: "30+ min exercise (walk, push-ups, squats, planks)",
      },
    ],
  },
  {
    id: "skills",
    title: "Skill Development & Research",
    tasks: [
      { id: "technical_skills", label: "Technical learning / research" },
      { id: "practical_projects", label: "Built practical project work" },
      { id: "english_communication", label: "Practiced English communication" },
    ],
  },
  {
    id: "career",
    title: "Career Development",
    tasks: [
      { id: "apply_jobs", label: "Applied for jobs / freelance outreach" },
      { id: "portfolio_github", label: "Improved portfolio or GitHub" },
      { id: "interview_networking", label: "Interview prep or networking" },
    ],
  },
  {
    id: "screen_sleep",
    title: "Screen-time & Sleep",
    tasks: [
      { id: "sleep_before_12", label: "Slept before 12:00 AM" },
      {
        id: "no_phone_bedtime",
        label: "No phone before sleep or right after waking up",
      },
      { id: "avoid_scrolling", label: "Avoided social media & mindless scrolling" },
    ],
  },
  {
    id: "destiny",
    title: "Destiny & Future Planning",
    tasks: [
      {
        id: "future_reflection",
        label: "Reflected on career direction & long-term goals",
      },
    ],
  },
  {
    id: "personality",
    title: "Self-improvement & Personality",
    tasks: [
      {
        id: "personality_practice",
        label: "Practiced listening, speaking, manners & composure",
      },
    ],
  },
  {
    id: "journaling",
    title: "Daily Journaling & Planning",
    autoDiaryTask: true,
    tasks: [{ id: "plan_next_day", label: "Planned tomorrow" }],
  },
];

export function cloneDefaultGoals(): GoalCategory[] {
  return DEFAULT_GOALS.map((cat) => ({
    ...cat,
    tasks: cat.tasks.map((t) => ({ ...t })),
  }));
}

export function getDayCompletion(
  entry: DailyEntry,
  goals: GoalCategory[]
): {
  done: number;
  total: number;
  percent: number;
} {
  let done = 0;
  let total = 0;

  for (const goal of goals) {
    if (goal.hasPrayers) {
      total += PRAYERS.length;
      for (const prayer of PRAYERS) {
        if (entry.prayers[prayer.id]) done += 1;
      }
    }

    for (const task of goal.tasks) {
      total += 1;
      if (entry.completedTasks[task.id]) done += 1;
    }

    if (goal.autoDiaryTask) {
      total += 1;
      if (entry.diaryText.trim().length > 0) done += 1;
    }
  }

  return {
    done,
    total,
    percent: total > 0 ? Math.round((done / total) * 100) : 0,
  };
}
