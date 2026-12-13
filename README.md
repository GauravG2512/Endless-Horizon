<p align="center">
  <img src="docs/banner.svg" alt="Endless Horizons — A Quiet Road, Forever" width="100%" />
</p>

# Endless Horizons

**A quiet road, forever.**

Endless Horizons is a browser-native 3D endless driving experience built around open-road flow, procedural landscapes, and synthesized mechanical acoustics. There are no lap timers, finish lines, or checkpoint gates—only an uninterrupted two-lane highway winding through rolling hills, lakeside valleys, suburban avenues, and dense late-night city canyons under a living sky.

---

## Screenshots

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/title-screen.png" alt="Title Screen" width="100%" />
      <br />
      <sub><strong>Title Screen</strong> — Live attract-mode cruise over a golden-hour mountain ridge</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/vehicle-select.png" alt="Choose Your Vehicle" width="100%" />
      <br />
      <sub><strong>Garage Lineup</strong> — Real-time 3D turntable previews across Street and JDM classes</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/night-cruise-supra.png" alt="Night Cruise in Toyota Supra MK4" width="100%" />
      <br />
      <sub><strong>Night Avenue Run</strong> — Toyota Supra MK4 under warm streetlights and volumetric beams</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/downtown-run-hyper.png" alt="High-Speed Downtown Run in Hyper Coupe" width="100%" />
      <br />
      <sub><strong>Downtown Canyon</strong> — Hyper Coupe pushing 328 km/h past illuminated high-rises</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/horizon.svg" alt="Telemetry Divider" width="100%" />
</p>

---

## The Garage

Every machine in Endless Horizons runs on its own physical chassis parameters—wheelbase, weight distribution, aerodynamic drag, downforce curve, multi-gear ratios, and custom Web Audio harmonic synthesis.

| Vehicle | Class | Powertrain & Character | Top Speed | Curb Weight | Redline |
| :--- | :--- | :--- | :---: | :---: | :---: |
| **Classic Coupe** | Street | Balanced front-engine coupe; light, predictable, and effortless to slide | 187 km/h | 1,250 kg | 6,800 RPM |
| **Performance SUV** | Street | Twin-turbo V8 heavyweight with high torque and planted all-weather traction | 280 km/h | 2,250 kg | 6,600 RPM |
| **Toyota Supra MK4** | JDM | High-boost 2JZ-GTE twin-turbo inline-6 with compressor surge flutter on lift-off | 340 km/h | 1,380 kg | 8,200 RPM |
| **Hyper Coupe** | Street | Mid-engine exotic with active downforce curve and razor-sharp high-speed grip | 400 km/h | 1,500 kg | 8,600 RPM |

---

## World & Simulation

- **Infinite Procedural Terrain & Road Network** — Multi-octave simplex noise sculpts continuous valleys, ridges, rivers, guardrails, streetlamps, and urban districts ahead of the car while recycling distant chunks seamlessly.
- **24-Hour Celestial & Weather Cycle** — Smooth transitions across dawn, midday sun, golden hour, blue hour, and starlit night, paired with dynamic clear skies, overcast cloud decks, dense fog, and rain-slicked asphalt.
- **Living Highway & Skyline** — Two-way AI traffic with active headlights and brake lamps shares the highway while distant aircraft strobe across the upper atmosphere.
- **100% Procedural Web Audio Engine** — Zero pre-recorded sound samples. Multi-oscillator firing harmonics, sub-bass exhaust rumble, turbo spool, blow-off valves, 2JZ compressor flutter, transmission gear whine, overrun crackles, tire scrub, wind rush, rain patter, dual-tone horn, and flasher relay clicks are synthesized in real time.

---

## Controls

| Key | Action |
| :--- | :--- |
| `W` / `S` or `Up` / `Down` | Throttle and Brake / Reverse |
| `A` / `D` or `Left` / `Right` | Steer |
| `Space` | Handbrake (initiate drift) |
| `Shift` | Nitrous Oxide (NOS) boost |
| `H` | Dual-tone horn |
| `J` / `L` | Left / Right turn signals |
| `K` | Hazard lights |
| `C` | Toggle Chase and Close cameras |
| `R` | Reset vehicle onto the road |
| `Esc` | Pause / Settings |

<p align="center">
  <img src="docs/horizon.svg" alt="Telemetry Divider" width="100%" />
</p>

---

## Tech Stack & Architecture

```mermaid
flowchart TB
    subgraph Platform["Runtime & Build Pipeline"]
        TS["TypeScript 7"]
        THREE["Three.js r187 (WebGL2)"]
        WEBAUDIO["Web Audio API Synthesizer"]
        VITE["Vite 8 Bundler"]
        VERCEL["Vercel Edge Hosting"]
    end

    subgraph Core["Game Loop & State"]
        GAME["Game Engine (Fixed-Step Loop)"]
        INPUT["Input Controller"]
        CAM["Camera Controller (Chase / Close)"]
        UI["HUD & Vehicle Turntable Previews"]
    end

    subgraph Vehicle["Vehicle Dynamics & Rendering"]
        VCTRL["Vehicle Controller & Autopilot"]
        VPHYS["Vehicle Physics (Gearbox, Grip, NOS)"]
        VMOD["Procedural 3D Vehicle Models & Lights"]
        SKID["Tire Skid Mark Ribbon Pool"]
    end

    subgraph World["Endless World Streaming"]
        CHUNKS["Chunk Manager"]
        ROAD["Spline Road & Barrier Generator"]
        TERRAIN["Noise Terrain & Water Generator"]
        VEG["Instanced Vegetation & City Buildings"]
    end

    subgraph Atmos["Environment & Traffic"]
        TOD["24h Time of Day & Sky Shader"]
        WEATHER["Dynamic Weather (Clear / Fog / Rain)"]
        LIGHTS["Pooled Streetlamp & Headlight System"]
        TRAFFIC["Two-Way Traffic & Overhead Aircraft"]
    end

    TS --> GAME
    VITE --> VERCEL
    GAME --> THREE
    GAME --> INPUT
    GAME --> VCTRL
    GAME --> CHUNKS
    GAME --> TOD
    GAME --> WEATHER
    GAME --> TRAFFIC
    GAME --> CAM
    GAME --> UI
    GAME --> WEBAUDIO

    VCTRL --> VPHYS
    VCTRL --> VMOD
    VPHYS --> SKID

    CHUNKS --> ROAD
    CHUNKS --> TERRAIN
    CHUNKS --> VEG

    TOD --> LIGHTS
    WEATHER --> LIGHTS
```
