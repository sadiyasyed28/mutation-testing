import type { AgentExecutionRecord } from '../types/evidence';
import { AgentExecutionRow } from './AgentExecutionRow';

interface AgentExecutionProps {
  agents: AgentExecutionRecord[];
}

export function AgentExecution({ agents }: AgentExecutionProps) {
  return (
    <section
      aria-label="Agent execution"
      className="space-y-4 border-b border-[var(--border)] py-7"
    >
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
          Agent execution
        </h2>
        <span className="text-[14px] text-[var(--text-secondary)]">
          {agents.length} {agents.length === 1 ? 'agent' : 'agents'}
        </span>
      </div>

      <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
        {agents.map((agent) => (
          <AgentExecutionRow key={agent.key} agent={agent} />
        ))}
      </ul>
    </section>
  );
}
