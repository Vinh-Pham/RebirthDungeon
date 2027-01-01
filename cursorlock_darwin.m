#import <Cocoa/Cocoa.h>
#import <CoreGraphics/CoreGraphics.h>
#import <dispatch/dispatch.h>

extern void goOnNativeMouseDelta(double dx, double dy);

static id gMouseMonitor = nil;
static BOOL gCursorLocked = NO;
static BOOL gCursorHidden = NO;

static void runOnMain(void (^block)(void)) {
    if ([NSThread isMainThread]) {
        block();
    } else {
        dispatch_sync(dispatch_get_main_queue(), block);
    }
}

static CGPoint windowCenterInCGCoords(NSWindow *window) {
    NSRect contentInWindow = [window contentLayoutRect];
    NSRect contentInScreen = [window convertRectToScreen:contentInWindow];
    NSArray<NSScreen *> *screens = [NSScreen screens];
    CGFloat primaryHeight = screens.count > 0 ? screens[0].frame.size.height : 0.0;
    return CGPointMake(
        NSMidX(contentInScreen),
        primaryHeight - NSMidY(contentInScreen)
    );
}

int nativeLockCursorInWindow(void *nsWindowPtr) {
    __block int locked = 0;
    runOnMain(^{
        NSWindow *window = (__bridge NSWindow *)nsWindowPtr;
        if (window == nil || ![window isVisible]) {
            locked = 0;
            return;
        }

        // Only lock when the application is active and this window is key
        if (![NSApp isActive] || ![window isKeyWindow]) {
            locked = 0;
            return;
        }

        CGPoint center = windowCenterInCGCoords(window);
        CGWarpMouseCursorPosition(center);
        CGAssociateMouseAndMouseCursorPosition(false);

        if (!gCursorHidden) {
            [NSCursor hide];
            gCursorHidden = YES;
        }

        if (gMouseMonitor == nil) {
            NSEventMask mask =
                NSEventMaskMouseMoved |
                NSEventMaskLeftMouseDragged |
                NSEventMaskRightMouseDragged |
                NSEventMaskOtherMouseDragged;

            gMouseMonitor = [NSEvent addLocalMonitorForEventsMatchingMask:mask handler:^NSEvent *(NSEvent *event) {
                if (gCursorLocked) {
                    double dx = (double)[event deltaX];
                    double dy = (double)[event deltaY];
                    if (dx != 0.0 || dy != 0.0) {
                        goOnNativeMouseDelta(dx, dy);
                    }
                }
                return event;
            }];
        }

        gCursorLocked = YES;
        locked = 1;
    });
    return locked;
}

void nativeUnlockCursor(void) {
    runOnMain(^{
        gCursorLocked = NO;

        if (gMouseMonitor != nil) {
            [NSEvent removeMonitor:gMouseMonitor];
            gMouseMonitor = nil;
        }

        CGAssociateMouseAndMouseCursorPosition(true);

        if (gCursorHidden) {
            [NSCursor unhide];
            gCursorHidden = NO;
        }
    });
}
