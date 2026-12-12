export interface StressTestPreset {
  id: string;
  label: string;
  badge: string;
  description: string;
  text: string;
}

export const JUDGE_PRESETS: StressTestPreset[] = [
  {
    id: 'benchmark-vague',
    label: '1. Benchmark Vague',
    badge: 'Minimal Input',
    description: '4-word request testing zero-hallucination defaults.',
    text: 'Build a modern website quickly',
  },
  {
    id: 'messy-whatsapp',
    label: '2. Messy WhatsApp Chat',
    badge: 'Fragmented + PII',
    description: 'Fragmented lines with ASAP, clean look, partial date, and PII.',
    text: `hey! I'm Sarah Jenkins from SweetCrumb Bakery LLC
need a new website with a clean look
must have menu page + contact form
launch ASAP maybe by the 18th??
email me at sarah.jenkins@sweetcrumb.io or call 415-890-2314`,
  },
  {
    id: 'contradictory-scope',
    label: '3. Contradictory Scope Trap',
    badge: 'Scope Conflict',
    description: 'Pairs "simple 1-page site" with complex auth, dashboard & Stripe.',
    text: `We need a simple 1-page site for our startup, Northstar Labs Inc.
It must include user login, admin dashboard, and Stripe checkout so customers can pay online.
Looking to keep this low-budget and wrap up quickly.`,
  },
  {
    id: 'informal-global',
    label: '4. Informal Global Request',
    badge: 'Slang & Typos',
    description: 'Casual typo-heavy request missing content ownership & DoD.',
    text: `yo pls build an ecomerce site idk if shopify or custom yet
need prodct catalog, shopping cart, and mobile frindly layout
branding/text maybe later not sure who writes it
budget kinda tight around $600 lmk when u can start`,
  },
];
