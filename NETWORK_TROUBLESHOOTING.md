# SANCTUARY OS local networking and Expo Go troubleshooting

## Known-good local topology

- FastAPI: `0.0.0.0:8000`
- Vite Director dashboard: `0.0.0.0:5173`
- Civilian Metro: `0.0.0.0:8081`
- Hero Metro: `0.0.0.0:8082`
- Expo native apps call FastAPI directly using the PC's Wi-Fi IPv4 address.
- The Director browser connects its WebSocket directly to the same PC hostname on port `8000`. Vite proxies only `/api` and `/assets`; it no longer proxies `/ws`.

## 1. Verify FastAPI from the PC

```powershell
Invoke-RestMethod http://127.0.0.1:8000/health
Invoke-RestMethod http://192.168.1.5:8000/health
Test-NetConnection 127.0.0.1 -Port 8000
```

Replace `192.168.1.5` with the active Wi-Fi IPv4 address from `ipconfig`.

## 2. SDK 52 requires a matching Expo Go client

Both projects intentionally stay on Expo SDK 52. The current Play Store Expo Go tracks the latest SDK and is not a replacement for the matching SDK 52 Android client. Install the SDK 52 Android build from:

`https://expo.dev/go?device=true&platform=android&sdkVersion=52`

If Android refuses to install the older APK over a newer Expo Go version, uninstall the current Expo Go app first, then install the SDK 52 APK. This does not affect the source projects on the PC.

Both mobile `package.json` files explicitly include `expo-asset` `~11.0.5`. Run `npm install` in each mobile project before starting Metro. Do not run `npx expo install` in a folder where the local `expo` package has not yet been installed; otherwise `npx` may offer to download the latest Expo CLI.

## 3. Preferred connection: LAN

Connect the phone and PC to the same normal Wi-Fi network (not a guest network with client isolation). From the repository root, use:

```powershell
.\scripts\start-civilian-expo.ps1
.\scripts\start-hero-expo.ps1
```

The scripts detect the active default-route LAN IPv4 and use ports `8081` and `8082`. If detection chooses the wrong adapter, pass the address explicitly:

```powershell
.\scripts\start-civilian-expo.ps1 -ApiHost 192.168.1.5
.\scripts\start-hero-expo.ps1 -ApiHost 192.168.1.5
```

The scripts set `EXPO_PUBLIC_API_BASE_URL` and `EXPO_PUBLIC_WS_URL` to the same PC address and use `expo start --go --lan --clear`.

## 4. Test from the phone browser

Before scanning a QR code, open the following from Chrome on the phone:

- `http://192.168.1.5:8000/health`
- `http://192.168.1.5:8081/status` while Civilian Metro is running
- `http://192.168.1.5:8082/status` while Hero Metro is running

Expected Metro response: `packager-status:running`.

If the PC can open these URLs but the phone cannot, the project code is not the blocker. Check Windows Firewall inbound access for Python on port `8000`, Node/Metro on `8081` and `8082`, the Private network profile, VPN/antivirus firewall rules, and router guest/client isolation.

## 5. Expo tunnel limitation

`expo start --tunnel` depends on Expo's third-party ngrok tunnel service. An error such as `ngrok tunnel took too long to connect` can occur during intermittent ngrok connectivity or when local firewall/antivirus software blocks the tunnel client. It is independent of the FastAPI API and cannot be fixed by changing the app's API URL. Prefer LAN mode when both devices share Wi-Fi. Tunnel mode also does not tunnel FastAPI: the phone still needs access to the configured backend URL.

## 6. Connectivity diagnostic

Run from the repository root:

```powershell
.\scripts\test-local-connectivity.ps1 -ApiHost 127.0.0.1
```

The script checks FastAPI, Vite, and both Metro status endpoints. Phone-side checks are still required to confirm Wi-Fi and firewall reachability.
