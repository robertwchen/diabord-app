// The walk (walk.swift) finds buttons the way a screen reader does, and an app only offers them while the Mac uses its accessibility features.
// This answers "yes, it does" inside the test app alone, so the walk works on every Mac and no setting is touched.
extern int _AXSAccessibilityEnabled(void), _AXSApplicationAccessibilityEnabled(void);
static int yes(void) { return 1; }
__attribute__((used, section("__DATA,__interpose"))) static const struct { const void *new, *old; } swap[] = {
  { (const void *)yes, (const void *)_AXSAccessibilityEnabled }, { (const void *)yes, (const void *)_AXSApplicationAccessibilityEnabled } };
