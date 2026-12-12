import {
  DIMENSIONS,
  type BriefField,
  type ChecklistItem,
  type ClarifyingQuestion,
  type ContradictionItem,
  type DimensionCategory,
} from '../types';

export type CopyChannel = 'whatsapp' | 'email' | 'markdown';

export function formatForChannel(
  channel: CopyChannel,
  params: {
    readinessIndex: number;
    briefFields: Record<DimensionCategory, BriefField>;
    checklist: ChecklistItem[];
    questions: ClarifyingQuestion[];
    contradictions: ContradictionItem[];
  }
): string {
  const { readinessIndex, briefFields, checklist, questions, contradictions } = params;

  if (channel === 'whatsapp') {
    const lines: string[] = [
      `Hi! Thanks for sending over your project details. Here's a quick summary of what we confirmed and a few questions so we can finalize scope (Readiness: ${readinessIndex}%):`,
      '',
      '*Confirmed Scope & Checklist:*',
    ];
    for (const item of checklist) {
      lines.push(
        item.confirmed
          ? `• ✅ ${item.label}: ${item.value}`
          : `• ⏳ ${item.label}: ${item.value}`
      );
    }
    if (contradictions.length > 0) {
      lines.push('', '*Scope Points to Align On:*');
      for (const c of contradictions) {
        lines.push(`• ⚠️ ${c.title}: "${c.quote_a}" vs "${c.quote_b}"`);
      }
    }
    lines.push('', '*Quick Questions Before We Quote:*');
    questions.forEach((q, idx) => {
      lines.push(`${idx + 1}. [${q.priority}] ${q.question}`);
    });
    return lines.join('\n');
  }

  if (channel === 'email') {
    const lines: string[] = [
      'Subject: Quick Clarifications to Finalize Your Project Brief',
      '',
      'Hello,',
      '',
      `Thank you for sharing your project request. To ensure we quote accurately with zero assumptions, we have summarized confirmed items below (Current Brief Readiness: ${readinessIndex}%).`,
      '',
      '1. DRAFT PROJECT BRIEF SUMMARY',
    ];
    for (const dim of DIMENSIONS) {
      const f = briefFields[dim];
      lines.push(`- ${dim}: ${f.value}`);
    }
    if (contradictions.length > 0) {
      lines.push('', '2. SCOPE ALIGNMENT ALERTS');
      for (const c of contradictions) {
        lines.push(`- ${c.title}: ${c.reason}`);
      }
    }
    lines.push(
      '',
      `${contradictions.length > 0 ? '3' : '2'}. CLARIFYING QUESTIONS`
    );
    questions.forEach((q, idx) => {
      lines.push(`${idx + 1}. (${q.priority} Priority) ${q.question}`);
    });
    lines.push(
      '',
      'Once we have your thoughts on the items marked "To be confirmed", we will send over the finalized timeline and estimate.',
      '',
      'Best regards,'
    );
    return lines.join('\n');
  }

  // Markdown
  const lines: string[] = [
    `# Project Brief Draft (Readiness: ${readinessIndex}%)`,
    '',
    '## Structured Scope (6 Dimensions)',
  ];
  for (const dim of DIMENSIONS) {
    const f = briefFields[dim];
    lines.push(`- **${dim}** (${f.status}): ${f.value}`);
  }
  lines.push('', '## Deliverables Checklist');
  for (const item of checklist) {
    const box = item.confirmed ? '[x]' : '[ ]';
    lines.push(`- ${box} **${item.label}**: ${item.value}`);
  }
  if (contradictions.length > 0) {
    lines.push('', '## Scope Conflict Alerts');
    for (const c of contradictions) {
      lines.push(`- **${c.title}** (${c.severity}): ${c.reason}`);
    }
  }
  lines.push('', '## Clarifying Questions');
  questions.forEach((q, idx) => {
    lines.push(`${idx + 1}. **[${q.priority}]** ${q.question}`);
  });
  return lines.join('\n');
}
