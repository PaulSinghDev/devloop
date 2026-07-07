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

interface SkillRule {
  type: "guardrail" | "domain";
  enforcement: "block" | "suggest" | "warn";
  priority: "critical" | "high" | "medium" | "low";
  promptTriggers?: PromptTriggers;
}

interface SkillRules {
  version: string;
  skills: Record<string, SkillRule>;
}

interface MatchedSkill {
  name: string;
  matchType: "keyword" | "intent" | "fuzzy";
  matchScore?: number;
  matchedKeyword?: string;
  config: SkillRule;
}

async function main() {
  try {
    // Read input from stdin
    const input = readFileSync(0, "utf-8");
    const data: HookInput = JSON.parse(input);
    const prompt = data.prompt.toLowerCase();

    // Load skill rules
    const projectDir = process.env.CLAUDE_PROJECT_DIR || "$HOME/project";
    const rulesPath = join(projectDir, ".claude", "skills", "skill-rules.json");
    const rules: SkillRules = JSON.parse(readFileSync(rulesPath, "utf-8"));

    const matchedSkills: MatchedSkill[] = [];
    const matchedNames = new Set<string>();

    // --- Pass 1: Exact keyword matching ---
    for (const [skillName, config] of Object.entries(rules.skills)) {
      const triggers = config.promptTriggers;
      if (!triggers?.keywords) continue;

      const keywordMatch = triggers.keywords.some((kw) => prompt.includes(kw.toLowerCase()));
      if (keywordMatch) {
        matchedSkills.push({ name: skillName, matchType: "keyword", config });
        matchedNames.add(skillName);
      }
    }

    // --- Pass 2: Regex intent pattern matching ---
    for (const [skillName, config] of Object.entries(rules.skills)) {
      if (matchedNames.has(skillName)) continue;
      const triggers = config.promptTriggers;
      if (!triggers?.intentPatterns) continue;

      const intentMatch = triggers.intentPatterns.some((pattern) => {
        const regex = new RegExp(pattern, "i");
        return regex.test(prompt);
      });
      if (intentMatch) {
        matchedSkills.push({ name: skillName, matchType: "intent", config });
        matchedNames.add(skillName);
      }
    }

    // --- Pass 3: Fuzzy keyword matching ---
    let maxKeywordWords = 1;
    for (const [skillName, config] of Object.entries(rules.skills)) {
      if (matchedNames.has(skillName)) continue;
      const keywords = config.promptTriggers?.keywords;
      if (!keywords) continue;
      for (const kw of keywords) {
        const wc = wordCount(normalizeForFuzzy(kw));
        if (wc > maxKeywordWords) maxKeywordWords = wc;
      }
    }

    const normalizedPrompt = normalizeForFuzzy(data.prompt);
    const ngrams = generateNgrams(normalizedPrompt, maxKeywordWords);
    const fuseBySize = buildFuseIndices(ngrams);

    for (const [skillName, config] of Object.entries(rules.skills)) {
      if (matchedNames.has(skillName)) continue;
      const keywords = config.promptTriggers?.keywords;
      if (!keywords) continue;

      const result = fuzzyMatchKeywords(keywords, fuseBySize);
      if (result.matched) {
        matchedSkills.push({
          name: skillName,
          matchType: "fuzzy",
          matchScore: result.score,
          matchedKeyword: result.keyword,
          config,
        });
        matchedNames.add(skillName);
      }
    }

    // Generate output if matches found
    if (matchedSkills.length > 0) {
      let output = "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n";
      output += "🎯 SKILL ACTIVATION CHECK\n";
      output += "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n";

      // Group by priority
      const critical = matchedSkills.filter((s) => s.config.priority === "critical");
      const high = matchedSkills.filter((s) => s.config.priority === "high");
      const medium = matchedSkills.filter((s) => s.config.priority === "medium");
      const low = matchedSkills.filter((s) => s.config.priority === "low");

      const formatSkill = (s: MatchedSkill): string => {
        const suffix = s.matchType === "fuzzy" ? " (fuzzy match)" : "";
        return `  → ${s.name}${suffix}\n`;
      };

      if (critical.length > 0) {
        output += "⚠️ CRITICAL SKILLS (REQUIRED):\n";
        critical.forEach((s) => (output += formatSkill(s)));
        output += "\n";
      }

      if (high.length > 0) {
        output += "📚 RECOMMENDED SKILLS:\n";
        high.forEach((s) => (output += formatSkill(s)));
        output += "\n";
      }

      if (medium.length > 0) {
        output += "💡 SUGGESTED SKILLS:\n";
        medium.forEach((s) => (output += formatSkill(s)));
        output += "\n";
      }

      if (low.length > 0) {
        output += "📌 OPTIONAL SKILLS:\n";
        low.forEach((s) => (output += formatSkill(s)));
        output += "\n";
      }

      output += "ACTION: Use Skill tool BEFORE responding\n";
      output += "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n";

      console.log(output);
    }

    process.exit(0);
  } catch (err) {
    console.error("Error in skill-activation-prompt hook:", err);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Uncaught error:", err);
  process.exit(1);
});
