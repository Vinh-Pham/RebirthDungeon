package main

import (
	"fmt"
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// CursorService locks/unlocks the OS mouse cursor inside the application window
// while the game is actively unpaused and streams raw native deltas to the scene.
type CursorService struct {
	mu            sync.Mutex
	window        *application.WebviewWindow
	desiredLocked bool
	activeLocked  bool
}

func NewCursorService() *CursorService {
	cs := &CursorService{}
	setNativeMouseDeltaHandler(cs.onNativeMouseDelta)
	return cs
}

func (c *CursorService) attachWindow(win *application.WebviewWindow) {
	c.mu.Lock()
	c.window = win
	c.mu.Unlock()
}

func (c *CursorService) onNativeMouseDelta(dx, dy float64) {
	c.mu.Lock()
	win := c.window
	locked := c.activeLocked
	c.mu.Unlock()

	if !locked || win == nil {
		return
	}

	win.ExecJS(fmt.Sprintf("window.__rebirthNativeMouseDelta?.(%.4f,%.4f);", dx, dy))
}

// SetLocked locks the mouse cursor inside the application window when true,
// and releases it when false. Returns true if native OS cursor lock is active.
func (c *CursorService) SetLocked(locked bool) bool {
	c.mu.Lock()
	c.desiredLocked = locked
	win := c.window
	c.mu.Unlock()

	if !locked {
		platformUnlockCursor()
		c.mu.Lock()
		c.activeLocked = false
		c.mu.Unlock()
		return false
	}

	if win == nil {
		return false
	}

	ok := platformLockCursor(win.NativeWindow())
	c.mu.Lock()
	c.activeLocked = ok
	c.mu.Unlock()
	return ok
}

// IsLocked reports whether native OS cursor lock is currently active.
func (c *CursorService) IsLocked() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.activeLocked
}

// handleWindowFocus re-engages native cursor lock if the game is unpaused.
func (c *CursorService) handleWindowFocus() {
	c.mu.Lock()
	want := c.desiredLocked
	win := c.window
	c.mu.Unlock()

	if !want || win == nil {
		return
	}

	ok := platformLockCursor(win.NativeWindow())
	c.mu.Lock()
	c.activeLocked = ok
	c.mu.Unlock()

	if ok {
		win.ExecJS("window.__rebirthNativeLockChanged?.(true);")
	}
}

// handleWindowLostFocus always releases the OS cursor immediately so switching
// apps (Cmd+Tab, clicks on other windows) never traps the user's cursor.
func (c *CursorService) handleWindowLostFocus() {
	c.mu.Lock()
	wasLocked := c.activeLocked || c.desiredLocked
	c.activeLocked = false
	win := c.window
	c.mu.Unlock()

	platformUnlockCursor()

	if wasLocked && win != nil {
		win.ExecJS("window.__rebirthNativeLockChanged?.(false);window.__rebirthRequestPause?.();")
	}
}

// release ensures the OS cursor is restored on shutdown or window close.
func (c *CursorService) release() {
	c.mu.Lock()
	c.desiredLocked = false
	c.activeLocked = false
	c.mu.Unlock()
	platformUnlockCursor()
}
