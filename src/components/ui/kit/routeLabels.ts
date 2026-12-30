// Humanized names for route segments, used by PageHeader to build breadcrumb
// trails and back labels. Add an entry whenever a new route is created —
// unknown segments fall back to Title Case of the slug.

export const ROUTE_LABELS: Record<string, string> = {
  // Tabs
  robot:   "Robot",
  program: "Program",
  control: "Control",
  io:      "I/O",
  space:   "Space",

  // Robot
  "connected-robot": "Connected Robot",
  about:             "About",
  config:            "Configure",
  alarms:            "Alarms",
  backup:            "Backup & Restore",

  // Program
  builder:           "Program Builder",
  "cnc-builder":     "CNC Builder",
  "monitor-program": "Monitor",
  "phone-programs":  "Local Programs",
  "robot-programs":  "Programs",
  routines:          "Routines",
  background:        "Background",
  vision:            "Vision",
  "vision-editor":   "Vision Editor",
  "inspection":      "Inspection",
  manual:            "Manual",
  "manual-chapter":  "Chapter",
  "manual-step":     "Instruction",

  // Control
  jog: "Jog & Teach",
  gamepad: "Gamepad",

  // I/O
  auxiliary:         "Aux Axis",
  cameras:           "Cameras",
  configure:         "Configure",
  "configure-relay": "Configure Relay",
  ioDevices:             "Nano IO",
  relay:             "Relay",
  stb:               "STB Servos",

  // Space
  grids:        "Grids",
  "grid-edit":  "Edit Grid",
  "local-teach": "Calibrate Local",
  "grid-teach": "Teach Grid",
  stacks:       "Stacks",
  "stack-edit": "Edit Stack",
  "stack-teach": "Teach Stack",
  conveyors:    "Conveyor Tracking",
  "conveyor-edit": "Edit Conveyor",
  locals:       "Locals",
  "local-edit": "Edit Local",
  points:       "Points",
  tools:        "Tools",
  "tool-edit":  "Edit Tool",
  "teach-tcp":  "Teach TCP",
  "view-3d":     "3D View",
  "scene-editor": "Scene Editor",
};

/** Label for a route segment: the map entry, or Title Case of the slug. */
export function labelForSegment(segment: string): string {
  const known = ROUTE_LABELS[segment];
  if (known) return known;
  return segment
    .split("-")
    .map(w => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}
