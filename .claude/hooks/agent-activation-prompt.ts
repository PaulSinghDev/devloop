#!/usr/bin/env node
import { readFileSync } from "fs";
import { join } from "path";
import {
  normalizeForFuzzy,
  generateNgrams,
  wordCount,
  buildFuseIndices,
  fuzzyMatchKeywords,
} from "./fuzzy-match.js";

interface HookInput {
  session_id: string;
  transcript_path: string;
  cwd: string;
  permission_mode: string;
  prompt: string;
}

interface PromptTriggers {
  keywords?: string[];
  intentPatterns?: string[];
}

interface AgentRule {
  priority: "critical" | "high" | "medium" | "low";
  description: string;
  promptTriggers?: PromptTriggers;
}

interface AgentRules {
  version: string;
  description: string;
  agents: Record<string, AgentRule>;
}

interface MatchedAgent {
  name: string;
  matchType: "keyword" | "intent" | "fuzzy";
  matchScore?: number;
  matchedKeyword?: string;
  config: AgentRule;
}

async function main() {
  try {
    // Read input from stdin
    const input = readFileSync(0, "utf-8");
    const data: HookInput = JSON.parse(input);
    const prompt = data.prompt.toLowerCase();

    // Load agent rules
    const projectDir = process.env.CLAUDE_PROJECT_DIR || "$HOME/project";
    const rulesPath = join(projectDir, ".claude", "skills", "agent-rules.json");
    const rules: AgentRules = JSON.parse(readFileSync(rulesPath, "utf-8"));

    const matchedAgents: MatchedAgent[] = [];
    const matchedNames = new Set<string>();

    // --- Pass 1: Exact keyword matching ---
    for (const [agentName, config] of Object.entries(rules.agents)) {
      const triggers = config.promptTriggers;
      if (!triggers?.keywords) continue;

      const keywordMatch = triggers.keywords.some((kw) => prompt.includes(kw.toLowerCase()));
      if (keywordMatch) {
        matchedAgents.push({ name: agentName, matchType: "keyword", config });
        matchedNames.add(agentName);
      }
    }

    // --- Pass 2: Regex intent pattern matching ---
    for (const [agentName, config] of Object.entries(rules.agents)) {
      if (matchedNames.has(agentName)) continue;
      const triggers = config.promptTriggers;
      if (!triggers?.intentPatterns) continue;

      const intentMatch = triggers.intentPatterns.some((pattern) => {
        const regex = new RegExp(pattern, "i");
        return regex.test(prompt);
      });
      if (intentMatch) {
        matchedAgents.push({ name: agentName, matchType: "intent", config });
        matchedNames.add(agentName);
      }
    }

    // --- Pass 3: Fuzzy keyword matching ---
    // Compute max keyword word count across all unmatched agents
    let maxKeywordWords = 1;
    for (const [agentName, config] of Object.entries(rules.agents)) {
      if (matchedNames.has(agentName)) continue;
      const keywords = config.promptTriggers?.keywords;
      if (!keywords) continue;
      for (const kw of keywords) {
        const wc = wordCount(normalizeForFuzzy(kw));
        if (wc > maxKeywordWords) maxKeywordWords = wc;
      }
    }

    // Generate n-grams from normalized prompt and build Fuse indices (once)
    const normalizedPrompt = normalizeForFuzzy(data.prompt);
    const ngrams = generateNgrams(normalizedPrompt, maxKeywordWords);
    const fuseBySize = buildFuseIndices(ngrams);

    for (const [agentName, config] of Object.entries(rules.agents)) {
      if (matchedNames.has(agentName)) continue;
      const keywords = config.promptTriggers?.keywords;
      if (!keywords) continue;

      const result = fuzzyMatchKeywords(keywords, fuseBySize);
      if (result.matched) {
        matchedAgents.push({
          name: agentName,
          matchType: "fuzzy",
          matchScore: result.score,
          matchedKeyword: result.keyword,
          config,
        });
        matchedNames.add(agentName);
      }
    }

    // Generate output if matches found
    if (matchedAgents.length > 0) {
      let output = "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n";
      output += "🤖 AGENT ACTIVATION CHECK\n";
      output += "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n";

      // Group by priority
      const critical = matchedAgents.filter((a) => a.config.priority === "critical");
      const high = matchedAgents.filter((a) => a.config.priority === "high");
      const medium = matchedAgents.filter((a) => a.config.priority === "medium");
      const low = matchedAgents.filter((a) => a.config.priority === "low");

      const formatAgent = (a: MatchedAgent): string => {
        const suffix = a.matchType === "fuzzy" ? " (fuzzy match)" : "";
        return `  → ${a.name}: ${a.config.description}${suffix}\n`;
      };

      if (critical.length > 0) {
        output += "⚠️ CRITICAL AGENTS (REQUIRED):\n";
        critical.forEach((a) => (output += formatAgent(a)));
        output += "\n";
      }

      if (high.length > 0) {
        output += "📚 RECOMMENDED AGENTS:\n";
        high.forEach((a) => (output += formatAgent(a)));
        output += "\n";
      }

      if (medium.length > 0) {
        output += "💡 SUGGESTED AGENTS:\n";
        medium.forEach((a) => (output += formatAgent(a)));
        output += "\n";
      }

      if (low.length > 0) {
        output += "📌 OPTIONAL AGENTS:\n";
        low.forEach((a) => (output += formatAgent(a)));
        output += "\n";
      }

      output += "ACTION: Use Task tool with subagent_type BEFORE responding\n";
      output += "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n";

      console.log(output);
    }

    process.exit(0);
  } catch (err) {
    console.error("Error in agent-activation-prompt hook:", err);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Uncaught error:", err);
  process.exit(1);
});
