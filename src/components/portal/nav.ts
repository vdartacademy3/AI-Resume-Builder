import {
  BarChart3,
  Bell,
  Bot,
  BrainCircuit,
  Briefcase,
  BriefcaseBusiness,
  CalendarClock,
  ClipboardList,
  Columns3,
  FilePenLine,
  Files,
  LayoutDashboard,
  LineChart,
  Plug,
  Search,
  Settings,
  SquarePlus,
  ScrollText,
  Star,
  Target,
  UserRound,
  UserSearch,
  Users,
  WandSparkles,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Shows the unread notification count. */
  badge?: "notifications";
}

export interface NavGroup {
  label?: string;
  items: NavItem[];
}

const dashboard: NavItem = { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard };
const builder: NavItem = { to: "/resume-builder", label: "Resume Builder", icon: FilePenLine };
const studio: NavItem = { to: "/ai-studio", label: "AI Studio", icon: BrainCircuit };
const assistant: NavItem = { to: "/assistant", label: "Assistant", icon: Bot };
const notifications: NavItem = {
  to: "/notifications",
  label: "Notifications",
  icon: Bell,
  badge: "notifications",
};
const settings: NavItem = { to: "/settings", label: "Settings", icon: Settings };

const CANDIDATE: NavGroup[] = [
  {
    items: [
      dashboard,
      { to: "/browse-jobs", label: "Browse Jobs", icon: Search },
      { to: "/my-applications", label: "My Applications", icon: ClipboardList },
      { to: "/profile", label: "My Profile", icon: UserRound },
    ],
  },
  {
    label: "Resumes",
    items: [
      builder,
      { to: "/my-resumes", label: "My Resumes", icon: Files },
      { to: "/jobs", label: "Job Match", icon: Target },
      studio,
    ],
  },
  { label: "Account", items: [notifications, assistant, settings] },
];

const RECRUITER: NavGroup[] = [
  {
    items: [
      dashboard,
      { to: "/post-job", label: "Post a Job", icon: SquarePlus },
      { to: "/manage-jobs", label: "Manage Jobs", icon: Briefcase },
      { to: "/applications", label: "Applications", icon: ClipboardList },
      { to: "/pipeline", label: "Pipeline", icon: Columns3 },
    ],
  },
  {
    label: "Candidates",
    items: [
      { to: "/browse-candidates", label: "Browse Candidates", icon: UserSearch },
      { to: "/talent-pool", label: "Talent Pool", icon: Users },
      { to: "/shortlisted", label: "Shortlisted Candidates", icon: Star },
      { to: "/interviews", label: "Interviews", icon: CalendarClock },
    ],
  },
  {
    label: "Tools",
    items: [
      { to: "/screening", label: "Screening", icon: WandSparkles },
      { to: "/analytics", label: "Talent Analytics", icon: BarChart3 },
      builder,
      studio,
    ],
  },
  { label: "Account", items: [notifications, assistant, settings] },
];

const PENDING_RECRUITER: NavGroup[] = [
  { items: [dashboard, builder] },
  { label: "Account", items: [notifications, settings] },
];

const ADMIN: NavGroup[] = [
  {
    items: [
      dashboard,
      { to: "/admin-candidates", label: "Manage Candidates", icon: UserRound },
      { to: "/admin-recruiters", label: "Manage Recruiters", icon: BriefcaseBusiness },
      { to: "/admin-jobs", label: "Manage Jobs", icon: Briefcase },
      { to: "/admin-applications", label: "Applications", icon: ClipboardList },
    ],
  },
  {
    label: "Platform",
    items: [
      { to: "/admin-integrations", label: "API Integrations", icon: Plug },
      { to: "/platform-analytics", label: "Platform Analytics", icon: LineChart },
      { to: "/activity-logs", label: "Activity Logs", icon: ScrollText },
      { to: "/admin-settings", label: "Platform Settings", icon: Settings },
    ],
  },
  {
    label: "Recruiter tools",
    items: [
      { to: "/post-job", label: "Post a Job", icon: SquarePlus },
      { to: "/browse-candidates", label: "Browse Candidates", icon: UserSearch },
      { to: "/talent-pool", label: "Talent Pool", icon: Users },
      { to: "/interviews", label: "Interviews", icon: CalendarClock },
      { to: "/screening", label: "Screening", icon: WandSparkles },
      { to: "/analytics", label: "Talent Analytics", icon: BarChart3 },
    ],
  },
  { label: "Account", items: [builder, notifications, { ...settings, label: "My Settings" }] },
];

export function navFor(role: string | null, approved: boolean): NavGroup[] {
  if (role === "admin") return ADMIN;
  if (role === "recruiter") return approved ? RECRUITER : PENDING_RECRUITER;
  return CANDIDATE;
}

export const PORTAL_LABEL: Record<string, string> = {
  admin: "Admin Portal",
  recruiter: "Recruiter Portal",
  candidate: "Candidate Portal",
};
