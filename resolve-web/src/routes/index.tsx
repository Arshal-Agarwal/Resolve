import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  BriefcaseBusiness,
  Building2,
  FileText,
  Fingerprint,
  GitBranch,
  LockKeyhole,
  ScrollText,
  Shield,
  ShieldCheck,
  Workflow,
} from "lucide-react";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Resolve — Unified Security. Intelligent Control." },
      {
        name: "description",
        content:
          "A unified operations console for identity, governance, workflows and security operations.",
      },
    ],
  }),
  component: LandingPage,
});

const capabilities = [
  {
    icon: Building2,
    title: "Organization management",
    description: "Manage organizations and tenant context from a shared operational workspace.",
    label: "ORGANIZATION",
  },
  {
    icon: Fingerprint,
    title: "Identity & access",
    description: "Bring user, team, role and permission administration into one console.",
    label: "IDENTITY",
  },
  {
    icon: BriefcaseBusiness,
    title: "Case operations",
    description: "Track operational cases, ownership, priority and resolution status.",
    label: "OPERATIONS",
  },
  {
    icon: Workflow,
    title: "Workflow orchestration",
    description: "Model stages, tasks and approval gates that guide work from intake to close.",
    label: "WORKFLOWS",
  },
  {
    icon: FileText,
    title: "Document management",
    description: "Keep case documents and their review status visible alongside operational work.",
    label: "DOCUMENTS",
  },
  {
    icon: ScrollText,
    title: "Audit & oversight",
    description: "Review recorded activity, approvals and service status across the workspace.",
    label: "GOVERNANCE",
  },
];

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-3">
      <span className="grid size-10 place-items-center rounded-xl border border-cyan-300/20 bg-cyan-300/10 text-lg font-bold text-cyan-200">
        R
      </span>
      <span className="text-lg font-semibold tracking-tight text-white">
        Resolve
        {compact ? null : (
          <span className="ml-2 hidden text-[10px] font-mono font-medium tracking-[0.18em] text-slate-500 sm:inline">
            SECURITY OPERATIONS
          </span>
        )}
      </span>
    </span>
  );
}

function LandingPage() {
  return (
    <main className="resolve-public min-h-screen overflow-hidden bg-[#080e18] text-slate-100">
      <div
        className="resolve-grid pointer-events-none fixed inset-0 opacity-30"
        aria-hidden="true"
      />
      <header className="relative z-10 border-b border-white/[0.08]">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-5 sm:px-8">
          <Link
            to="/"
            aria-label="Resolve home"
            className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
          >
            <Brand />
          </Link>
          <nav aria-label="Main navigation" className="flex items-center gap-3 sm:gap-8">
            <a
              href="#platform"
              className="hidden text-sm text-slate-400 transition hover:text-white sm:inline"
            >
              Platform
            </a>
            <a
              href="#capabilities"
              className="hidden text-sm text-slate-400 transition hover:text-white sm:inline"
            >
              Capabilities
            </a>
            <Link
              to="/login"
              search={{ redirect: "" }}
              className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3.5 py-2 text-sm font-medium text-slate-100 transition hover:border-cyan-200/50 hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 sm:px-4"
            >
              Access Console <ArrowUpRight className="size-4 text-cyan-200" />
            </Link>
          </nav>
        </div>
      </header>

      <section className="relative z-[1] mx-auto grid max-w-7xl items-center gap-14 px-5 pb-24 pt-20 sm:px-8 sm:pt-28 lg:grid-cols-[1.04fr_0.96fr] lg:gap-10 lg:pb-32 lg:pt-32">
        <div className="rise max-w-2xl">
          <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-cyan-200/15 bg-cyan-100/[0.04] px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-cyan-100/80">
            <span className="size-1.5 rounded-full bg-cyan-300 shadow-[0_0_12px_#67e8f9]" />
            Governance for work that matters
          </div>
          <h1 className="text-4xl font-semibold leading-[1.08] tracking-[-0.045em] text-white sm:text-6xl lg:text-[4.25rem]">
            Unified security.
            <br />
            <span className="text-slate-400">Intelligent control.</span>
          </h1>
          <p className="mt-7 max-w-xl text-base leading-7 text-slate-400 sm:text-lg sm:leading-8">
            Resolve connects identity, governance and operational work in one clear command surface.
            Shape workflows, move cases forward and keep ownership, approvals and activity in view.
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-3">
            <Link
              to="/login"
              search={{ redirect: "" }}
              className="inline-flex items-center gap-2 rounded-lg bg-cyan-300 px-5 py-3 text-sm font-semibold text-[#07121d] transition hover:bg-cyan-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#080e18]"
            >
              Access Resolve <ArrowRight className="size-4" />
            </Link>
            <a
              href="#platform"
              className="inline-flex items-center gap-2 rounded-lg px-4 py-3 text-sm font-medium text-slate-300 transition hover:bg-white/[0.05] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
            >
              Explore platform <ArrowDown className="size-4" />
            </a>
          </div>
          <div className="mt-12 flex flex-wrap gap-x-7 gap-y-3 border-t border-white/[0.08] pt-5 text-xs text-slate-500">
            <span className="inline-flex items-center gap-2">
              <ShieldCheck className="size-4 text-cyan-200/80" /> Identity & governance
            </span>
            <span className="inline-flex items-center gap-2">
              <GitBranch className="size-4 text-cyan-200/80" /> Cases & workflows
            </span>
            <span className="inline-flex items-center gap-2">
              <ScrollText className="size-4 text-cyan-200/80" /> Activity oversight
            </span>
          </div>
        </div>

        <PlatformVisual />
      </section>

      <section
        id="platform"
        className="relative z-[1] scroll-mt-20 border-y border-white/[0.08] bg-[#0c1421]/80"
      >
        <div className="mx-auto grid max-w-7xl gap-10 px-5 py-16 sm:px-8 lg:grid-cols-[0.8fr_1.2fr] lg:items-center lg:py-20">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-cyan-200/80">
              One operational picture
            </p>
            <h2 className="mt-4 max-w-md text-3xl font-semibold leading-tight tracking-[-0.03em] text-white sm:text-4xl">
              Connect people, process and oversight.
            </h2>
            <p className="mt-4 max-w-lg text-sm leading-7 text-slate-400">
              Resolve’s workspace brings organization context, access management and the work itself
              together—so teams can see how a case progresses, what needs approval and where
              activity is recorded.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <OverviewCard
              icon={<Fingerprint />}
              index="01"
              title="Establish context"
              body="Organizations, users, teams and role assignments."
            />
            <OverviewCard
              icon={<Workflow />}
              index="02"
              title="Move work forward"
              body="Cases progress through stages, tasks and approval gates."
            />
            <OverviewCard
              icon={<Shield />}
              index="03"
              title="Maintain oversight"
              body="Review documents, activity and operational status."
            />
          </div>
        </div>
      </section>

      <section
        id="capabilities"
        className="relative z-[1] mx-auto max-w-7xl scroll-mt-20 px-5 py-20 sm:px-8 lg:py-24"
      >
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-cyan-200/80">
              Platform capabilities
            </p>
            <h2 className="mt-4 text-3xl font-semibold tracking-[-0.03em] text-white sm:text-4xl">
              A clearer way to run operations.
            </h2>
          </div>
          <p className="max-w-md text-sm leading-6 text-slate-400">
            Explore the capabilities represented in the current Resolve workspace. Each module is
            designed around the operational context it serves.
          </p>
        </div>
        <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {capabilities.map((feature) => (
            <article
              key={feature.title}
              className="group rounded-xl border border-white/[0.09] bg-white/[0.025] p-5 transition duration-200 hover:-translate-y-0.5 hover:border-cyan-200/25 hover:bg-white/[0.04]"
            >
              <div className="flex items-center justify-between">
                <span className="grid size-10 place-items-center rounded-lg border border-cyan-100/10 bg-cyan-100/[0.05] text-cyan-100">
                  <feature.icon className="size-[18px]" strokeWidth={1.7} />
                </span>
                <span className="font-mono text-[9px] tracking-[0.16em] text-slate-600">
                  {feature.label}
                </span>
              </div>
              <h3 className="mt-5 text-base font-semibold text-slate-100">{feature.title}</h3>
              <p className="mt-2 text-sm leading-6 text-slate-400">{feature.description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="relative z-[1] border-y border-white/[0.08] bg-[#0c1421]/80">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-7 px-5 py-12 sm:px-8 md:flex-row md:items-center">
          <div>
            <p className="text-xl font-semibold tracking-tight text-white">
              See Resolve in action.
            </p>
            <p className="mt-2 max-w-xl text-sm leading-6 text-slate-400">
              Enter the demonstration console to explore the existing operational workspace and its
              modules.
            </p>
          </div>
          <Link
            to="/login"
            search={{ redirect: "" }}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-cyan-200/25 px-4 py-2.5 text-sm font-medium text-cyan-100 transition hover:border-cyan-200/60 hover:bg-cyan-100/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
          >
            Access the console <ArrowRight className="size-4" />
          </Link>
        </div>
      </section>

      <footer className="relative z-[1] mx-auto flex max-w-7xl flex-col gap-5 px-5 py-8 sm:px-8 md:flex-row md:items-center md:justify-between">
        <div>
          <Brand compact />
          <p className="mt-2 max-w-md text-xs leading-5 text-slate-500">
            An operations console for coordinating identity, governance and case work. This
            environment is a demonstration, not a production security boundary.
          </p>
        </div>
        <Link
          to="/login"
          search={{ redirect: "" }}
          className="inline-flex items-center gap-2 text-sm text-slate-300 transition hover:text-cyan-100"
        >
          Access Console <ArrowUpRight className="size-4" />
        </Link>
      </footer>
    </main>
  );
}

function PlatformVisual() {
  const modules = [
    {
      icon: <Fingerprint />,
      label: "Identity & organization",
      status: "Users, teams and tenant context",
    },
    {
      icon: <BriefcaseBusiness />,
      label: "Cases & workflows",
      status: "Stages, tasks and approvals",
    },
    {
      icon: <ScrollText />,
      label: "Documents & audit",
      status: "Operational records and activity",
    },
  ];

  return (
    <div className="rise relative mx-auto w-full max-w-[560px] lg:ml-auto">
      <div className="absolute -inset-8 rounded-full bg-cyan-400/[0.06] blur-3xl" />
      <div className="relative overflow-hidden rounded-2xl border border-white/[0.12] bg-[#0e1725] shadow-[0_30px_100px_rgba(0,0,0,0.4)]">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="grid size-8 place-items-center rounded-lg bg-cyan-300/10 text-cyan-100">
              <LockKeyhole className="size-4" />
            </span>
            <div>
              <p className="text-xs font-semibold text-white">Resolve platform map</p>
              <p className="mt-0.5 font-mono text-[9px] text-slate-500">ILLUSTRATIVE MODULE VIEW</p>
            </div>
          </div>
          <span className="flex items-center gap-1.5 rounded-full border border-emerald-300/15 bg-emerald-300/[0.06] px-2.5 py-1 font-mono text-[9px] text-emerald-200">
            <span className="size-1.5 rounded-full bg-emerald-300" /> CONSOLE
          </span>
        </div>
        <div className="p-5 sm:p-6">
          <div className="mb-4 flex items-center justify-between">
            <p className="text-xs font-medium text-slate-200">Connected capabilities</p>
            <span className="font-mono text-[9px] text-slate-500">PRODUCT OVERVIEW</span>
          </div>
          <div className="space-y-2.5">
            {modules.map((module) => (
              <div
                key={module.label}
                className="flex items-center gap-3 rounded-lg border border-white/[0.07] bg-white/[0.02] px-3 py-3"
              >
                <span className="grid size-8 place-items-center rounded-md bg-white/[0.04] text-cyan-100/90">
                  {module.icon}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-slate-200">{module.label}</p>
                  <p className="mt-1 text-[10px] text-slate-500">{module.status}</p>
                </div>
                <ArrowRight className="size-3.5 text-slate-600" />
              </div>
            ))}
          </div>
          <div className="mt-5 flex items-center justify-between border-t border-white/[0.07] pt-4">
            <p className="font-mono text-[9px] tracking-wide text-slate-500">
              IDENTITY · CASE FLOW · OVERSIGHT
            </p>
            <span className="size-1.5 rounded-full bg-cyan-200/80 shadow-[0_0_10px_#67e8f9]" />
          </div>
        </div>
      </div>
    </div>
  );
}

function OverviewCard({
  icon,
  index,
  title,
  body,
}: {
  icon: React.ReactNode;
  index: string;
  title: string;
  body: string;
}) {
  return (
    <article className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-4">
      <div className="flex items-center justify-between">
        <span className="text-cyan-100">{icon}</span>
        <span className="font-mono text-[9px] text-slate-600">{index}</span>
      </div>
      <h3 className="mt-5 text-sm font-semibold text-white">{title}</h3>
      <p className="mt-2 text-xs leading-5 text-slate-400">{body}</p>
    </article>
  );
}
