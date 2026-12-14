#import <Cocoa/Cocoa.h>
#import <ApplicationServices/ApplicationServices.h>
#include <stdint.h>
#include <sys/types.h>

// skidded from the old nox src ofc (but modified)

void updateFrames(uintptr_t base);
float frameWidth(void);
float frameHeight(void);
void drawFrames(NSRect bounds, NSPoint mouse);
void drawFov(NSRect bounds, NSPoint mouse);
void drawRadar(NSRect bounds);
bool radarContainsPoint(NSRect bounds, NSPoint point);
void radarPinch(CGFloat magnification);
void radarScrollZoom(CGFloat deltaY);
void radarMouseDown(NSRect bounds, NSPoint point);
void radarMouseDragged(CGFloat dx, CGFloat dy);
void radarMouseUp(void);
bool showOverlay(void);
bool useRbx(void* rbx);
pid_t rbxPid(void);
uintptr_t rbxBase(void);

bool rbxWindow(pid_t pid, NSRect* out, CGWindowID* id) {
    NSArray* windows = CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID));
    CGRect best = CGRectZero;
    CGWindowID bestId = kCGNullWindowID;

    for (NSDictionary* info in windows) {
        if ([info[(__bridge NSString*)kCGWindowOwnerPID] intValue] != pid)
            continue;
        if ([info[(__bridge NSString*)kCGWindowLayer] intValue] != 0)
            continue;

        CGRect rect = CGRectZero;
        if (!CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)info[(__bridge NSString*)kCGWindowBounds], &rect)) {
            continue;
        }
        if (rect.size.width * rect.size.height > best.size.width * best.size.height)
        {
            best = rect;
            bestId = [info[(__bridge NSString*)kCGWindowNumber] unsignedIntValue];
        }
    }

    if (best.size.width < 100 || best.size.height < 100)
        return false;

    NSScreen* primary = [NSScreen screens].firstObject;
    if (!primary)
        return false;

    *out = NSMakeRect(best.origin.x, NSMaxY(primary.frame) - CGRectGetMaxY(best), best.size.width, best.size.height);
    if (id)
        *id = bestId;
    return true;
}

static bool aboveRbx(NSWindow* panel, CGWindowID rbx) {
    NSArray* windows = CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID));
    NSUInteger panelIndex = NSNotFound;
    NSUInteger rbxIndex = NSNotFound;

    for (NSUInteger i = 0; i < windows.count; i++) {
        CGWindowID id = [windows[i][(__bridge NSString*)kCGWindowNumber] unsignedIntValue];
        if (id == panel.windowNumber)
            panelIndex = i;
        if (id == rbx)
            rbxIndex = i;
    }

    return panelIndex != NSNotFound && rbxIndex != NSNotFound && panelIndex < rbxIndex;
}

static bool mouseHitsRbx(CGWindowID rbx) {
    NSInteger hit = [NSWindow windowNumberAtPoint:[NSEvent mouseLocation] belowWindowWithWindowNumber:0];
    return hit > 0 && (CGWindowID)hit == rbx;
}

@interface Panel : NSPanel
@end

@implementation Panel
- (BOOL)canBecomeKeyWindow { return NO; }
- (BOOL)canBecomeMainWindow { return NO; }
@end

@interface View : NSView
@property void* rbx;
@end

static void drawFeatures(View* view) {
    NSPoint mouse = [view.window convertPointFromScreen:[NSEvent mouseLocation]];
    mouse = [view convertPoint:mouse fromView:nil];
    drawFrames(view.bounds, mouse);
    drawFov(view.bounds, mouse);
    drawRadar(view.bounds);
}

@implementation View

- (BOOL)isOpaque { return NO; }
- (BOOL)isFlipped { return YES; }

- (void)drawRect:(NSRect)dirtyRect {
    if (!useRbx(self.rbx))
        return;
    [[NSColor clearColor] setFill];
    NSRectFillUsingOperation(self.bounds, NSCompositingOperationCopy);
    drawFeatures(self);
}

@end

int start(void* rbx) {
    @autoreleasepool {
        [NSApplication sharedApplication];
        [NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];

        __block NSRect bounds = NSMakeRect(0, 0, 100, 100);
        __block CGWindowID rbxId = kCGNullWindowID;
        useRbx(rbx);
        rbxWindow(rbxPid(), &bounds, &rbxId);

        Panel* panel = [[Panel alloc] initWithContentRect:bounds styleMask:NSWindowStyleMaskBorderless | NSWindowStyleMaskNonactivatingPanel backing:NSBackingStoreBuffered defer:NO];
        panel.opaque = NO;
        panel.backgroundColor = [NSColor clearColor];
        panel.hasShadow = NO;
        panel.ignoresMouseEvents = YES;
        panel.hidesOnDeactivate = NO;
        panel.level = NSFloatingWindowLevel - 1;
        panel.collectionBehavior = NSWindowCollectionBehaviorCanJoinAllSpaces | NSWindowCollectionBehaviorFullScreenAuxiliary | NSWindowCollectionBehaviorIgnoresCycle;

        View* view = [[View alloc] initWithFrame:panel.contentView.bounds];
        view.rbx = rbx;
        view.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
        panel.contentView = view;

        __block NSPoint lastDrag = NSZeroPoint;
        NSPoint (^radarPoint)(void) = ^{
            NSPoint screen = [NSEvent mouseLocation];
            return [view convertPoint:[panel convertPointFromScreen:screen] fromView:nil];
        };

        [NSEvent addGlobalMonitorForEventsMatchingMask:NSEventMaskLeftMouseDown handler:^(NSEvent* event) {
            if (!panel.isVisible || !showOverlay() || !mouseHitsRbx(rbxId))
                return;
            NSPoint local = radarPoint();
            lastDrag = local;
            radarMouseDown(view.bounds, local);
        }];
        [NSEvent addGlobalMonitorForEventsMatchingMask:NSEventMaskLeftMouseDragged handler:^(NSEvent* event) {
            if (!panel.isVisible || !showOverlay())
                return;
            NSPoint local = radarPoint();
            if (!mouseHitsRbx(rbxId)) {
                lastDrag = local;
                return;
            }
            radarMouseDragged(local.x - lastDrag.x, local.y - lastDrag.y);
            lastDrag = local;
        }];
        [NSEvent addGlobalMonitorForEventsMatchingMask:NSEventMaskLeftMouseUp handler:^(NSEvent* event) {
            radarMouseUp();
        }];
        [NSEvent addGlobalMonitorForEventsMatchingMask:NSEventMaskMagnify handler:^(NSEvent* event) {
            if (!panel.isVisible || !showOverlay() || !mouseHitsRbx(rbxId))
                return;
            if (!radarContainsPoint(view.bounds, radarPoint()))
                return;
            radarPinch(event.magnification);
        }];
        [NSEvent addGlobalMonitorForEventsMatchingMask:NSEventMaskScrollWheel handler:^(NSEvent* event) {
            if (!panel.isVisible || !showOverlay() || !mouseHitsRbx(rbxId))
                return;
            if (!radarContainsPoint(view.bounds, radarPoint()))
                return;
            CGFloat dy = event.hasPreciseScrollingDeltas ? event.scrollingDeltaY : event.deltaY * 4.0;
            radarScrollZoom(dy);
        }];

        NSTimer* timer = [NSTimer timerWithTimeInterval:1.0 / 60 repeats:YES block:^(NSTimer* timer) {
            pid_t pid = rbxPid();
            if (!useRbx(rbx) || !showOverlay() ||
                NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier != pid) {
                [panel orderOut:nil];
                return;
            }

            if (!rbxWindow(pid, &bounds, &rbxId)) {
                rbxId = kCGNullWindowID;
                [panel orderOut:nil];
                return;
            }
            updateFrames(rbxBase());

            NSRect content = bounds;
            if (frameWidth() > 0)
                content.size.height = frameHeight() * bounds.size.width / frameWidth();
            if (!NSEqualRects(panel.frame, content))
                [panel setFrame:content display:NO];
            panel.level = NSFloatingWindowLevel - 1;
            if (rbxId != kCGNullWindowID && !aboveRbx(panel, rbxId))
                [panel orderFrontRegardless];
            [view setNeedsDisplay:YES];
        }];

        [[NSRunLoop mainRunLoop] addTimer:timer forMode:NSRunLoopCommonModes];
    }

    return 0;
}
