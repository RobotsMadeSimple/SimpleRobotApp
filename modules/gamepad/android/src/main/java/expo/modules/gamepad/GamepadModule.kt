package expo.modules.gamepad

import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.Window
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Native Android gamepad input for Xbox-style controllers, exposed to JS in the same shape the Web
 * Gamepad API uses so `useGamepadJog` can read it the same way on web and native:
 *   axes[0]=left X, axes[1]=left Y, axes[2]=right X, axes[3]=right Y (Android AXIS_X/Y/Z/RZ),
 *   axes[4]=hat X, axes[5]=hat Y; buttons[0..7] = A,B,X,Y,L1,R1,L2,R2 (jog uses 4/5 = LB/RB).
 *
 * Android delivers gamepad input as MotionEvents (joystick axes) and KeyEvents (buttons), and there
 * is no polling API (unlike the web). We capture them by wrapping the Activity's [Window.Callback]
 * while listening — that intercepts input at the window level, before the React Native view
 * hierarchy, so a focused view can't swallow the events first — and keep the latest state for
 * `getState()`, which the JS jog loop polls each frame. Android only; elsewhere the module isn't
 * linked and the JS wrapper no-ops.
 */
class GamepadModule : Module() {
  private val lock = Any()
  private val axes = FloatArray(6)
  private val buttons = BooleanArray(8)
  private var originalCallback: Window.Callback? = null

  /** Update the axes from a joystick MotionEvent. Returns true to consume it. */
  private fun handleMotion(event: MotionEvent): Boolean {
    if (!event.isFromSource(InputDevice.SOURCE_JOYSTICK) || event.action != MotionEvent.ACTION_MOVE) return false
    synchronized(lock) {
      axes[0] = event.getAxisValue(MotionEvent.AXIS_X)
      axes[1] = event.getAxisValue(MotionEvent.AXIS_Y)
      axes[2] = event.getAxisValue(MotionEvent.AXIS_Z)
      axes[3] = event.getAxisValue(MotionEvent.AXIS_RZ)
      axes[4] = event.getAxisValue(MotionEvent.AXIS_HAT_X)
      axes[5] = event.getAxisValue(MotionEvent.AXIS_HAT_Y)
    }
    return true
  }

  /** Update a button from a gamepad KeyEvent. Returns true to consume it (non-gamepad keys pass
   *  through so the back button etc. keep working). */
  private fun handleKey(event: KeyEvent): Boolean {
    val idx = buttonIndex(event.keyCode)
    if (idx < 0) return false
    when (event.action) {
      KeyEvent.ACTION_DOWN -> synchronized(lock) { buttons[idx] = true }
      KeyEvent.ACTION_UP -> synchronized(lock) { buttons[idx] = false }
    }
    return true
  }

  private fun buttonIndex(keyCode: Int): Int = when (keyCode) {
    KeyEvent.KEYCODE_BUTTON_A -> 0
    KeyEvent.KEYCODE_BUTTON_B -> 1
    KeyEvent.KEYCODE_BUTTON_X -> 2
    KeyEvent.KEYCODE_BUTTON_Y -> 3
    KeyEvent.KEYCODE_BUTTON_L1 -> 4
    KeyEvent.KEYCODE_BUTTON_R1 -> 5
    KeyEvent.KEYCODE_BUTTON_L2 -> 6
    KeyEvent.KEYCODE_BUTTON_R2 -> 7
    else -> -1
  }

  private fun gamepadConnected(): Boolean {
    for (id in InputDevice.getDeviceIds()) {
      val sources = (InputDevice.getDevice(id) ?: continue).sources
      val isGamepad = (sources and InputDevice.SOURCE_GAMEPAD) == InputDevice.SOURCE_GAMEPAD
      val isJoystick = (sources and InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK
      if (isGamepad || isJoystick) return true
    }
    return false
  }

  /** Delegates the whole [Window.Callback] to the real one, intercepting only gamepad input. */
  private class InputCallback(
    private val base: Window.Callback,
    private val onKey: (KeyEvent) -> Boolean,
    private val onMotion: (MotionEvent) -> Boolean,
  ) : Window.Callback by base {
    override fun dispatchKeyEvent(event: KeyEvent): Boolean =
      onKey(event) || base.dispatchKeyEvent(event)

    override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean =
      onMotion(event) || base.dispatchGenericMotionEvent(event)
  }

  override fun definition() = ModuleDefinition {
    Name("Gamepad")

    // Begin capturing gamepad input by wrapping the Activity's window callback. Idempotent: a second
    // call is a no-op while already listening.
    Function("startListening") {
      val activity = appContext.currentActivity
      activity?.runOnUiThread {
        val window = activity.window ?: return@runOnUiThread
        if (originalCallback != null) return@runOnUiThread // already listening
        val base = window.callback ?: return@runOnUiThread
        originalCallback = base
        window.callback = InputCallback(base, ::handleKey, ::handleMotion)
      }
      Unit
    }

    // Stop capturing, restore the real callback and clear state (so a stale deflection can't keep the
    // robot jogging).
    Function("stopListening") {
      val activity = appContext.currentActivity
      val base = originalCallback
      if (activity != null && base != null) {
        activity.runOnUiThread { activity.window?.callback = base }
      }
      originalCallback = null
      synchronized(lock) {
        axes.fill(0f)
        buttons.fill(false)
      }
    }

    // The latest gamepad state, polled by the JS jog loop each frame.
    Function("getState") {
      synchronized(lock) {
        mapOf(
          "connected" to gamepadConnected(),
          "axes" to axes.map { it.toDouble() },
          "buttons" to buttons.toList(),
        )
      }
    }
  }
}
