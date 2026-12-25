/** The views, grouped by what a person wants to do. The first entry of a group is where the group opens. */
export const GROUPS: { id: string; name: string; views: [view: string, name: string, says: string][] }[] = [
  { id: "observe", name: "Observe", views: [["overview", "Overview", "The project at a glance"], ["time", "Chronoscope", "Travel through every commit"], ["theater", "Theater", "Watch the project grow"]] },
  { id: "explore", name: "Explore", views: [["graph", "Graph", "Commits and their parent links"], ["observatory", "3D Observatory", "The commit graph in space"], ["constellation", "Constellation", "The same history as a star map"], ["branches", "Branches", "Where branches left and joined"], ["commits", "Commits", "Search and filter"]] },
  { id: "investigate", name: "Investigate", views: [["files", "Files", "Any folder at any commit"], ["lens", "Archaeology", "The life of one file or folder"], ["impact", "Impact", "What a commit touches"], ["compare", "Compare", "Two versions side by side"], ["since", "Since then", "What happened in between"]] },
  { id: "measure", name: "Measure", views: [["analytics", "Evolution", "Churn, rhythm and people"], ["architecture", "Architecture", "Folders and their dependencies"], ["health", "Health", "Signals worth a look"]] },
  { id: "recover", name: "Recover", views: [["recovery", "Recovery", "Find and restore deleted files"]] },
  { id: "tell", name: "Tell", views: [["capsules", "Time capsules", "Named moments with notes"], ["storyboard", "Storyboard", "The history in a few scenes"], ["journey", "Journey video", "Render the history as a film"], ["reports", "Reports", "CSV, JSON, HTML and patches"]] },
];
export const NAMES: Record<string, string> = Object.fromEntries(GROUPS.flatMap((g) => g.views.map(([v, n]) => [v, n])));
export const groupOf = (view: string) => GROUPS.find((g) => g.views.some((v) => v[0] === view));

/** Which part of a view's address holds its moment, and how the rail names it. */
export const MOMENT: Record<string, { key: string; label: string }> = {
  graph: { key: "sel", label: "Selected commit" }, constellation: { key: "sel", label: "Selected commit" }, commits: { key: "sel", label: "Selected commit" },
  files: { key: "at", label: "Files as of" }, lens: { key: "at", label: "Seen from" }, impact: { key: "at", label: "Impact of" }, architecture: { key: "at", label: "Structure as of" },
  since: { key: "from", label: "Since" }, compare: { key: "from", label: "Compare from" }, capsules: { key: "at", label: "New capsule at" }, overview: { key: "", label: "Travel to" },
};
