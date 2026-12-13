/** Policy skill source consumed by the Delegation Map plugin. Parsing and registration are added with the skill task. */
export type PolicySkillSource = Readonly<{
  id: "justice-delegation-policy";
  name: string;
  description: string;
  path: string;
  content: string;
}>;
