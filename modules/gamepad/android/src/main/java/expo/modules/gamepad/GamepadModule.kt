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
 *   axes[4]=hat X, axes[5]=hat Y;
 *   buttons[0..15] = A,B,X,Y,L1,R1,L2,R2,Back,Start,L3,R3,D-pad up/down/left/right;
 *   values[0..15] = the same buttons as 0..1, with the triggers (6 and 7) analogue.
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
  private val buttons = BooleanArray(16)
  /** Analogue trigger positions, 0..1. */
  private val triggers = FloatArray(2)
  /** The device the state came from, so its unplugging clears the state (another device that calls
   *  itself a gamepad can still be connected, and would otherwise keep a stale deflection alive). */
  private var lastDeviceId = -1
  private var originalCallback: Window.Callback? = null

  /** Update the axes from a joystick MotionEvent. Returns true to consume it. */
  private fun handleMotion(event: MotionEvent): Boolean {
    if (!event.isFromSource(InputDevice.SOURCE_JOYSTICK) || event.action != MotionEvent.ACTION_MOVE) return false
    synchronized(lock) {
      lastDeviceId = event.deviceId
      axes[0] = event.getAxisValue(MotionEvent.AXIS_X)
      axes[1] = event.getAxisValue(MotionEvent.AXIS_Y)
      axes[2] = event.getAxisValue(MotionEvent.AXIS_Z)
      axes[3] = event.getAxisValue(MotionEvent.AXIS_RZ)
      axes[4] = event.getAxisValue(MotionEvent.AXIS_HAT_X)
      axes[5] = event.getAxisValue(MotionEvent.AXIS_HAT_Y)
      // Controllers report the triggers on one of two axis pairs.
      triggers[0] = maxOf(event.getAxisValue(MotionEvent.AXIS_LTRIGGER), event.getAxisValue(MotionEvent.AXIS_BRAKE)).coerceIn(0f, 1f)
      triggers[1] = maxOf(event.getAxisValue(MotionEvent.AXIS_RTRIGGER), event.getAxisValue(MotionEvent.AXIS_GAS)).coerceIn(0f, 1f)
    }
    return true
  }

  /** Update a button from a gamepad KeyEvent. Returns true to consume it (non-gamepad keys pass
   *  through so the back button etc. keep working). */
  private fun handleKey(event: KeyEvent): Boolean {
    val idx = buttonIndex(event)
    if (idx < 0) return false
    // A trigger that has an analogue axis is read from it: its key fires at the lightest touch.
    if ((idx == 6 || idx == 7) && hasAnalogTriggers(event.device)) return true
    when (event.action) {
      // Auto-repeats are ignored, so a button still held after the state was cleared stays released.
      KeyEvent.ACTION_DOWN -> if (event.repeatCount == 0) synchronized(lock) {
        lastDeviceId = event.deviceId
        buttons[idx] = true
      }
      KeyEvent.ACTION_UP -> synchronized(lock) { buttons[idx] = false }
    }
    return true
  }

  private fun hasAnalogTriggers(device: InputDevice?): Boolean =
    device != null && (device.getMotionRange(MotionEvent.AXIS_LTRIGGER) != null ||
      device.getMotionRange(MotionEvent.AXIS_BRAKE) != null)

  private fun clearState() = synchronized(lock) {
    axes.fill(0f)
    buttons.fill(false)
    triggers.fill(0f)
  }

  private fun buttonIndex(event: KeyEvent): Int = when (event.keyCode) {
    KeyEvent.KEYCODE_BUTTON_A -> 0
    KeyEvent.KEYCODE_BUTTON_B -> 1
    KeyEvent.KEYCODE_BUTTON_X -> 2
    KeyEvent.KEYCODE_BUTTON_Y -> 3
    KeyEvent.KEYCODE_BUTTON_L1 -> 4
    KeyEvent.KEYCODE_BUTTON_R1 -> 5
    KeyEvent.KEYCODE_BUTTON_L2 -> 6
    KeyEvent.KEYCODE_BUTTON_R2 -> 7
    KeyEvent.KEYCODE_BUTTON_SELECT -> 8
    KeyEvent.KEYCODE_BUTTON_START -> 9
    KeyEvent.KEYCODE_BUTTON_THUMBL -> 10
    KeyEvent.KEYCODE_BUTTON_THUMBR -> 11
    // Some controllers send the D-pad as keys instead of the hat axes. A keyboard's or remote's
    // arrow keys use the same codes and must pass through.
    KeyEvent.KEYCODE_DPAD_UP -> if (fromGamepad(event)) 12 else -1
    KeyEvent.KEYCODE_DPAD_DOWN -> if (fromGamepad(event)) 13 else -1
    KeyEvent.KEYCODE_DPAD_LEFT -> if (fromGamepad(event)) 14 else -1
    KeyEvent.KEYCODE_DPAD_RIGHT -> if (fromGamepad(event)) 15 else -1
    else -> -1
  }

  private fun fromGamepad(event: KeyEvent): Boolean =
    event.isFromSource(InputDevice.SOURCE_GAMEPAD) || event.isFromSource(InputDevice.SOURCE_JOYSTICK)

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
    private val onFocusLost: () -> Unit,
  ) : Window.Callback by base {
    override fun dispatchKeyEvent(event: KeyEvent): Boolean =
      onKey(event) || base.dispatchKeyEvent(event)

    override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean =
      onMotion(event) || base.dispatchGenericMotionEvent(event)

    // A dialog or another app on top takes the input from here on, including the release of whatever
    // is held, so forget it now.
    override fun onWindowFocusChanged(hasFocus: Boolean) {
      if (!hasFocus) onFocusLost()
      base.onWindowFocusChanged(hasFocus)
    }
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
        window.callback = InputCallback(base, ::handleKey, ::handleMotion, ::clearState)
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
      clearState()
    }

    // The latest gamepad state, polled by the JS jog loop each frame.
    Function("getState") {
      synchronized(lock) {
        val connected = gamepadConnected()
        if (!connected || (lastDeviceId >= 0 && InputDevice.getDevice(lastDeviceId) == null)) {
          clearState()
          lastDeviceId = -1
        }
        val pressed = List(16) { i ->
          when (i) {
            6, 7 -> buttons[i] || triggers[i - 6] > 0.5f
            12 -> buttons[i] || axes[5] < -0.5f
            13 -> buttons[i] || axes[5] > 0.5f
            14 -> buttons[i] || axes[4] < -0.5f
            15 -> buttons[i] || axes[4] > 0.5f
            else -> buttons[i]
          }
        }
        mapOf(
          "connected" to connected,
          "axes" to axes.map { it.toDouble() },
          "buttons" to pressed,
          "values" to pressed.mapIndexed { i, down ->
            if ((i == 6 || i == 7) && !buttons[i]) triggers[i - 6].toDouble() else if (down) 1.0 else 0.0
          },
        )
      }
    }
  }
}
