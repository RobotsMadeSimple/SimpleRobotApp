# SimpleRobotApp

The control app for [Robots Made Simple](https://github.com/RobotsMadeSimple) robots. It connects to a [SimpleRobotController](https://github.com/RobotsMadeSimple/SimpleRobotController) on your network. From there you can jog and teach the robot, write programs as blocks or as text, set up I/O and cameras, and watch the robot move in 3D.

It runs on Android, in a web browser, or as a Windows desktop app.

## How it connects

```mermaid
flowchart LR
  App["SimpleRobotApp"] <-->|"WebSocket (default port 9000)"| Ctl["SimpleRobotController"]
  Ctl <-->|USB| HW["Robot and devices"]
```

## What it does

| Tab | What it's for |
|---|---|
| **Robot** | Connect to a robot on your network, change its settings and limits, see alarms, and back up or restore it. |
| **Control** | Jog the robot and teach positions. |
| **Program** | Build programs as blocks or as text, run and monitor them, and learn how with the built-in manual. |
| **Space** | Set up the robot's work area, like saved positions, grids of parts, stacks, tools and conveyors, and see it all in 3D. |
| **I/O** | Connect and control sensors, outputs, cameras, scales and extra motors. |

## Supported robots

- **ASTRO**, the 4-axis robot arm
- **ASTRO Mini**, a smaller ASTRO
- **CNC 4-axis** machines

## Requirements

- [Node.js 18](https://nodejs.org/) or newer
- A running [SimpleRobotController](https://github.com/RobotsMadeSimple/SimpleRobotController) on the same network

## Getting started

```bash
git clone https://github.com/RobotsMadeSimple/SimpleRobotApp.git
cd SimpleRobotApp
npm install
npx expo start
```

Press `a` to open it on Android or `w` to open it in a browser. The Android and Windows apps find robots on the network by themselves. A web browser can't search the network, so there you type in the address. To connect by hand, type in the robot's IP address. Add the port too (for example `192.168.1.50:9100`) if the controller isn't on the default port 9000.

## Platforms

| Platform | Status | Run it |
|---|---|---|
| Android | Tested | `npm run android` |
| Web | Tested | `npm run web` |
| Windows desktop | Supported | `npm run electron:build` |
| iOS | Untested | |

> [!TIP]
> Finding robots on the network, NFC and the Xbox controller only work in an Android development build, not in Expo Go. In Expo Go, type in the robot's address instead.

## Project layout

| Folder | What's in it |
|---|---|
| `app/` | Screens, one folder per tab |
| `src/` | Components, the robot connection and data models |
| `modules/` | Native Android modules |
| `scripts/` | Build and screen-testing tools |
| `docs/` | Design guides |

## Related repos

- [SimpleRobotController](https://github.com/RobotsMadeSimple/SimpleRobotController), the server this app connects to
- [SimpleArduino](https://github.com/RobotsMadeSimple/SimpleArduino), firmware for the Arduino boards
- [ASTRO](https://github.com/RobotsMadeSimple/ASTRO), print files and build docs for the robot
- [SimpleTooling](https://github.com/RobotsMadeSimple/SimpleTooling), grippers and other tools

## License

MIT. See [LICENSE](LICENSE).
