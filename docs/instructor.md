# Instructor notes

These notes cover the ready tabs (Unit A, tabs 1–4): open and closed loop, first- and second-order systems, and on-off control. They are written for the instructor and TAs. Tabs 5–14 (PID, analysis, MPC) will be added in later build phases.

The answer notes below are visible to anyone who opens the repository. If that matters for graded work, use the variations listed under each tab instead of the default challenges.

## Ways to use the challenges

- **Homework check:** students click Export JSON after passing a challenge and upload the file. It records the tab state and `challengePassed: true`. The site has no server, so a student who wants to can edit the file or their browser storage. A link that already contains the answer does not tick the challenge, but treat the export as a low-stakes self-check, not proof. For graded work, ask for the reasoning too, or use the variations below.
- **Starting points:** set up a tab, click Copy link and post the link. Students open the tab already configured.
- **Lab reports:** Export CSV gives the plotted data (time series), ready to plot or fit.

## 1. Open vs closed loop

**Goals:** what feedback is; why open loop fails when the world differs from the plan; proportional correction; why some error remains; gain amplifies sensor noise; actuators have limits.

**In class:** start with Kp = 0: both cars are open loop and slow down identically on the hill. Raise Kp and the closed-loop car recovers. Tick Loaded: the open-loop car now cruises at about 92 km/h even on the flat (its force was calibrated for an empty car), while the closed-loop car holds 99.6 km/h at Kp = 100. Then tick Speedometer noise and push Kp to 1500: the speed error is tiny but the engine force plot becomes a band of noise.

**Challenge note:** with a 6% hill, Loaded and Speedometer noise, gains of 400–490 N per km/h pass (the slider steps by 10). Below 400 the speed error exceeds 2.5 km/h; above 490 the throttle jitter exceeds 250 N. With the force limit also on, only 440–490 pass: at lower gains the engine saturates during the climb. The point is the trade-off, not one number.

**Variations:** find the smallest gain that keeps the error under 5 km/h at an 8% grade with the force limit on (there is none: the engine cannot climb it, which is the lesson); estimate the steady-state error on the hill from the force balance and compare.

**Link forward:** tab 5 (proportional control) and tab 6 (integral action removes the steady error).

## 2. First-order systems

**Goals:** the first-order step response; reading τ and K from data; τ = RC; the DC motor's τ and gain from its physical constants; back-EMF.

**In class:** RC with the marks on: point to 63.2% at τ, 95% at 3τ. Show the initial slope reaching the final value at t = τ. Switch to the motor and increase the inertia: τ grows in proportion. Raise Kt: τ falls, because stronger back-EMF brakes the rotor sooner.

**Challenge note:** the mystery box is one of 64 pairs, K ∈ {0.4, 0.6, 0.8, 1.2, 1.5, 2.0, 2.5, 3.0} and τ ∈ {0.15, 0.25, 0.4, 0.6, 0.8, 1.2, 1.6, 2.0} s, picked at random per student and stored scrambled in the link. Both answers must be within 5%. The most common mistake is typing the final value as K; the check says to divide by the 5 V step. The time cursor's number box accepts any time, so a careful reading gets τ within a few percent even for the fastest box (τ = 0.15 s).

**Variations:** choose R and C for τ = 10 ms with C from the E6 series; find the motor inertia that doubles τ; fit ln(1 − y/y∞) against t from the exported CSV and get τ from the slope.

## 3. Second-order systems

**Goals:** natural frequency and damping ratio from physical parts; under-, critically and over-damped responses; overshoot, peak, rise and settling times; poles; the mechanical-electrical analogy (m ↔ L, c ↔ R, k ↔ 1/C).

**In class:** start underdamped (c = 2): 53% overshoot and slow ringing. Sweep c and watch the poles slide round the ωn circle and onto the real axis at ζ = 1. Show the formula and measured overshoot agreeing. Switch to RLC and match the same ζ with R.

**Challenge note:** with m = 1 kg and k = 25 N/m (ωn = 5 rad/s), damping c from 7.8 to 9.2 N·s/m passes (ζ ≈ 0.78–0.92). Below 7.8 the 2% settling time jumps above 1 s because the first overshoot pokes outside the band; above 9.2 the response is too sluggish. Critical damping (c = 10) does not pass: a little overshoot settles faster than none, which is the point of the challenge. The approximation 4/(ζωn) predicts 1.0 s at ζ = 0.8 but the measured value is 0.75 s; the theory drawer warns that the formula is an estimate.

**Variations:** meet the same spec with m = 2 kg (c must change, by how much?); find R for ζ = 0.7 with L = 100 mH and C = 100 µF; a car suspension spec (overshoot under 10%, settling under 1.5 s) for given m and k.

## 4. On-off with hysteresis

**Goals:** bang-bang control; why hysteresis; the trade-off between band width and switching rate; stored energy (the radiator) carrying the output past the thresholds; the link to the Schmitt trigger.

**In class:** start with noise off, band 1 °C: a few slow cycles (six over the four hours). Tick noise and set the band to 0: the heater chatters (over a hundred switchings an hour). Widen the band and the chatter stops. Untick the radiator: the room now stays within a few hundredths of a degree of the band (20.47 to 21.51 °C), showing that the overshoot came from stored heat. What is left comes from the thermostat only reading every 10 s.

**Challenge note:** with noise and the radiator on, bands of 0.6, 0.7 and 0.8 °C pass (21 ± 0.6 °C after the first hour, at most 8 switchings an hour). Narrower bands switch too often on noise; at 0.9 °C and above the radiator's stored heat carries the room below 20.4 °C. The run is seeded, so every student sees the same noise.

**Variations:** without noise, how narrow can the band be before switching exceeds 8 per hour?; estimate the heater's duty cycle from the heat balance (loss at 21 °C is (21 − 5)/0.01 = 1.6 kW of 2.5 kW, so 64%) and compare with the readout.

**Link forward:** the digital logic lab's debouncing tab (Schmitt trigger); PID (tab 6) for a controller that modulates instead of switching.

## 15. Cornering physics

**Goals:** why a curve has a speed limit, √(μgR); friction coefficients of real surfaces; slip angle and the tyre's peak; understeer and oversteer; reading a simulation against a formula.

**In class:** start wet (μ = 0.6), 50 m curve. Run 50, 60 and 70 km/h and compare each with the textbook 62 km/h. Then set 60 km/h with rear tyres at 80%: it spins. Put the rear back to 100% and the front to 80%: it runs wide. Point at the grip-used plot each time: whichever axle reaches 100% first decides how the car fails.

**Challenge note:** with wet road, a 50 m curve, 55% front and new tyres, the car holds up to 62 km/h and spins at 63; any holding run at 61 km/h or more passes. The formula gives 61.8 km/h. The run history makes the search visible: a good answer brackets the limit (a hold at 62, a failure at 63).

**Why the simulation matches the formula so closely:** the expert driver steers with curvature feedforward and traction control stops the engine spending rear grip, so the limit is the tyres'. Without weight transfer (the model has none), front and rear reach their limits at the same sideways acceleration on equal tyres; weight balance changes how much steering the curve needs below the limit (the understeer gradient shown under the inputs), not where the limit is. That is a deliberate simplification, listed on the About page.

**Variations:** predict the limit on ice for a 30 m curve before running it; find how worn the rear tyres can be before the car spins at 55 km/h; double the radius and check the √2 rule.

## 16. Steering around a lap

**Goals:** path-following controllers used on real robots and autonomous cars; the lookahead/gain trade-off; how delay turns an eager controller into an oscillating one.

**In class:** Club circuit, 35 km/h, pure pursuit. Run lookahead 20 m (smooth but cutting every corner: steady offsets on the line-error plot), then 1.5 m (weaving: ripples on both plots), then 3 m. Switch to Stanley and sweep k the same way. Then raise the speed to 40 km/h: a 2 m lookahead, fine at 35 km/h, now weaves to about 5.5 m off the line.

**Challenge note:** at 35 km/h, lookaheads from 2 to 5 m pass (the box accepts 0.5 m steps); 1.5 m weaves and 5.5 m or more cuts corners past 0.55 m. The weave only exists because the steering lags its command by 0.15 s.

**Variations:** find the best Stanley gain at 35 km/h and compare its worst error with pure pursuit's; on the oval, compare 60 and 80 km/h: at 60 km/h a 5 m lookahead is best, while at 80 km/h anything under about 16 m spins the car (a rule of thumb is a lookahead proportional to speed).

## 17. Speed planning

**Goals:** speed limits from curvature; braking distance from v² = v₀² − 2bd; the forward-backward sweep used in vehicle and robot motion planning; trading margin for time.

**In class:** run the defaults (60% of the grip, 0.4 g braking): clean but slow. Raise the grip to 100%: much faster. Go to 130%: the car leaves the road or spins. Compare the planned and actual speed plots: where the car cannot follow the plan, the tyres or the engine are at their limit.

**Challenge note:** a clean lap under 39 s on the dry Club circuit needs at least 90% of the grip with braking of 0.6 g or more (38.8–39.1 s), or 95–100% with any braking from 0.4 g; 105% or more spins. The best constant speed that stays on the road (about 40 km/h) laps in about 65 s, a point worth making explicitly.

**Variations:** find the fastest clean lap on a wet road; with 100% of the grip, how much lap time does braking at 0.4 g instead of 1 g cost, and why so little? (Most of the lap time is set by the curves, not the straights.)
