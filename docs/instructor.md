# Instructor notes

These notes cover the ready tabs: Unit A (tabs 1–4: open and closed loop, first- and second-order systems, on-off control), Unit B (tabs 5–8: PID), Unit C (tabs 9–12: poles, root locus, Bode, state space), Unit D (tabs 13–14: model predictive control) and Unit E (tabs 15–17: vehicles on a track). They are written for the instructor and TAs.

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

## 5. Proportional control

**Goals:** proportional control; why P leaves a steady error, 1/(1 + K Kp); gain versus overshoot; instability past a critical gain; the Routh–Hurwitz test as a way to find it without simulating.

**In class:** start at Kp = 0.05: slow, half the setpoint missing. Double Kp a few times and read the measured error against the formula each time. Then go past the critical gain (1.23 V per rad/s) and watch it grow. Turn on the load: the error grows by the same factor. Turn on the voltage limit at high gain and point out that saturation hides overshoot, which is why the challenge turns it off.

**Challenge note:** with the limit, load and noise off, gains of 0.21 to 0.24 V per rad/s pass (20% error needs Kp ≥ 0.21; 25% overshoot allows Kp ≤ 0.24). The narrowness is the point: P alone cannot have small error and a calm response.

**Variations:** predict the error at Kp = 0.4 from the formula, then measure; find the critical gain by bisection in the tab and compare with Routh; with the load on, what gain keeps the speed within 10% of the setpoint?

## 6. PI and PID

**Goals:** what each term does; integral action against a load; windup and anti-windup; derivative kick; filtered derivatives; tuning by hand.

**In class:** P only (Kp 4): fast, but the load at 0.8 s leaves a few degrees of error. Add Kd to allow more Kp without overshoot. Add a little Ki: the error after the load disappears. Then show windup: anti-windup off, Ki 60, and point at the I trace climbing while the voltage sits at 12 V. Then derivative kick: derivative-on-measurement off and the D trace spikes at the step (about 55 V with Kp 4 and Kd 0.3; more with a larger Kp, because the derivative filter's time constant Kd/(10 Kp) gets shorter).

**Challenge note:** passes need all three terms. Examples: Kp 10, Ki 5, Kd 0.3 (4.4% overshoot, 0.22 s); Kp 8, Ki 5, Kd 0.25; Kp 15, Ki 10, Kd 0.4. Ki = 0 always leaves the load error; Kd = 0 always overshoots too much. Larger Ki speeds up load recovery but adds overshoot to the step, a classic trade-off; setpoint weighting would separate the two and is a good discussion point.

**Variations:** find the largest Ki that still passes; meet the spec with the voltage limit at 6 V (edit the code, or discuss what changes); compare load recovery with and without anti-windup.

## 7. Discrete-time PID

**Goals:** sampling and the zero-order hold; the hold as a Ts/2 delay; how sampling destabilizes a loop that is stable in continuous time; the exact discrete-time pole for P control of a first-order plant.

**In class:** start at 5 ms with the continuous run shown: the two curves overlap. Slide Ts up: at 20 ms the sampled loop overshoots; at 30 ms it rings; at 40 ms it is unstable. Point at the staircase voltage and the dots: between dots the controller is blind. The readout "P alone would go unstable above" shows the exact boundary from the discrete pole.

**Challenge note:** with Kp 0.2 and Ki 3, 18 ms and 19 ms pass (2.3% and 8.6% overshoot); 20 ms gives 14.9%. The jump is steep: the overshoot is about 1% up to 17 ms.

**Variations:** with Ki = 0, check the readout's critical gain by finding the boundary in the tab; how many samples per time constant does the 19 ms answer correspond to (about 4)? Compare with the 10–20 rule of thumb and discuss why this loop tolerates slower sampling.

## 8. Plant gallery

**Goals:** one controller structure, many plants; unstable and double-integrator plants; why gains have units and do not transfer; feedforward (hover thrust).

**In class:** pendulum with P only: it falls or oscillates. Add D: it stands. Point at the cart drifting away and set up tab 12. Drone with P only: it bounces round 5 m (49% overshoot); add D. Then try the good motor gains on the other two.

**Challenge note:** example passing gains: motor Kp 10, Ki 5, Kd 0.3; pendulum Kp 40, Ki 0, Kd 3 (with Ki = 0, any Kp from 20 up with Kd from 2 to 8 works); drone Kp 8, Ki 0.5, Kd 6 (with Ki 0.5 it needs Kd of at least about 3 at Kp 8, 4 at Kp 15 and 7 at Kp 30; at Kp 4 or less it is too slow to arrive in time whatever Kd). The gains are stored per plant in the link.

**Variations:** what is the smallest pendulum Kp that can hold it at all? (It must beat gravity: roughly (M + m) g, about 12 N per rad.) Remove the drone's hover feedforward in the code and see how much integral it then needs.

## 9. Poles and step response

**Goals:** reading a step response from the pole positions: the angle from the negative real axis sets the damping ratio and so the overshoot, the distance from the imaginary axis sets the decay rate and so the settling time (about 4/σ); two real poles and a dominant pole; what a zero does.

**In class:** start at −1 ± 4j (45.6% overshoot, settling about 4 s). Slide the real part left and watch settling shrink while the overshoot falls; slide the imaginary part down and watch only the overshoot fall. Then switch to two real poles and move one far left: the response turns into the slow pole's first-order curve. Add a zero near the poles and show the overshoot it adds with no change to the poles.

**Challenge note:** a pair with no zero, overshoot ≤ 5% (ζ ≥ 0.69) and settling ≤ 1 s. The shaded region is the answer: at a real part of −5, imaginary parts from 2 to about 5 pass; at −4, only about 2.5 to 3 pass (the 4/σ estimate says 1 s exactly, so the measured settling decides); at −3 nothing passes. Dragging the marker into the shaded region is enough.

**Variations:** where must the poles go for 10% overshoot and 0.5 s settling? With a zero at −3, how far left must the poles move to keep the overshoot under 5%?

## 10. Root locus

**Goals:** the closed-loop poles as a function of gain; where branches start and end; breakaway points and asymptotes; finding a gain for a damping ratio; the crossing into the right half-plane as the gain margin.

**In class:** on 1/(s(s+2)(s+5)), raise K from small: two poles meet, break away and curve right; the third goes left. The crossing is at K = 70, s = ±j√10. Then the loop with a zero: its branches bend back and stay in the left half-plane. Finally the motor loop: the crossing gain is 1.227, the Routh result from tab 5.

**Challenge note:** for 1/(s(s+2)(s+5)), ζ = 0.5 ± 0.02 on the dominant pair needs K between about 10.8 and 12.0 (11.37 gives 0.5 exactly).

**Variations:** find by hand where the asymptotes meet the real axis (σ = −7/3) and check against the plot; what gain gives the fastest decay on the dominant pair?

## 11. Bode and margins

**Goals:** reading gain and phase margins from a Bode plot; the rule of thumb ζ ≈ PM/100; that a delay leaves the magnitude alone and costs ωcT of phase; the same critical gain seen three ways.

**In class:** the motor loop at K = 0.1 has a phase margin of 99° and a gain margin of 12.3×, which is 1.227/0.1: the same critical gain as tab 5 and tab 10. Raise K and watch the phase margin fall and the closed-loop step start to ring. Then add delay at K = 0.32: 45° of margin at no delay becomes about 41° at 1 ms, 37° at 2 ms and 26° at 5 ms.

**Challenge note:** the motor loop with no delay; K between about 0.297 and 0.346 V per rad/s gives 45 ± 3° (0.32 gives 45.0° at 68 rad/s, with a gain margin of 3.83×). Choosing another loop or adding a delay is reported as not meeting the challenge.

**Variations:** what delay takes the K = 0.32 loop to zero phase margin? (The crossover does not move with delay, so ωcT = 45° gives T = 0.785/67.9 ≈ 11.6 ms; check it in the tab.) Compare the rule of thumb ζ ≈ PM/100 with the overshoot measured in the step response.

## 12. State space

**Goals:** a system as x' = Ax; eigenvalues as poles; the phase portrait (spiral, node, saddle, centre); controllability; full state feedback u = −Kx placing every pole at once with Ackermann's formula; a linear design tested on the nonlinear plant; actuator limits as the real bound on how fast poles can go.

**In class:** in the portrait part, start from the default stable spiral, make d positive to get an unstable spiral, then flip the sign of b for a saddle. Relate each picture to the eigenvalues shown. Then the feedback part: the cart-pole from tab 8 starts 0.5 m off centre and 8° over. PID in tab 8 could hold the pole up but let the cart drift; state feedback brings both home. Raise the pole radius and watch the force peak grow.

**Challenge note:** radii from about 3.2 to 4.1 rad/s pass. Below that the cart is still more than 1 cm out at 4 s; from about 4.2 the force reaches its 20 N limit, and from about 5.4 the pole falls over. The default radius of 2 is too slow.

**Variations:** start the pole at 15° and find the new window; place the four poles on a line instead of a circle by editing `butterworth4` in `engine/scenarios.js`, and compare the peak force.

## 13. Basic MPC, closed loop

**Goals:** the receding horizon (plan N steps, apply one, measure, replan); the cost weights as the tuning knobs; limits handled inside the plan instead of by clamping; why the repeated measurement is the feedback; what the end of the horizon does.

**In class:** start with the defaults (horizon 2 s, R = 0.01, no speed weight): the cart rides the 6 N limit, overshoots 4 cm and settles at about 3 s. Move the time slider and show each dashed plan: only its first force is used. Switch to "Plan once": the same model, no measurement, and the cart coasts on to about 1.43 m, because the plan ends at 2 s with the cart still moving and nothing in the cost cared about what came after. Back to replanning, turn on a position limit at 1.00 m: no overshoot, and it settles sooner (about 1.8 s), with no retuning. Then set the actual mass to 3 kg: replanning still gets there (11 cm of overshoot); played back once, it stops 28 cm past the target. With the 1.00 m limit on and 3 kg, the cart crosses the limit by about 6 mm: the plans keep to it, the real cart does not quite (tab 14 picks this up).

**Challenge note:** actual mass 3 kg, force limit 6 N, replanning. It needs some speed weight and a small R. Passing examples: speed weight 0.3 with R = 0.002 to 0.003 and N from 10 up; speed weight 0.2 with R = 0.001 and N from 6; speed weight 0.15 with R = 0.0003. Too little speed weight overshoots; too much (0.4 and up with these R) is too slow. The position limit is allowed but not needed.

**Variations:** with the model right (2 kg), how short can the horizon be before the response degrades? (Try N = 3: 32 cm of overshoot.) Find weights that keep the peak force under 3 N without a force limit. Compare a long-horizon, unconstrained run with LQR for the same weights (they are the same controller).

## 14. MPC challenge

**Goals:** a constraint only matters once it is inside the horizon; the horizon must cover the time to stop; soft constraints; constraint tightening (a safety margin) because constraints are only checked at the samples.

**In class:** the default (N = 4, a 0.4 s horizon) accelerates towards the wall for half a second and only brakes when the wall enters its plans, by then too late: it hits the wall by 23 mm. Use the time slider to show the plans before 0.4 s never reaching the wall. The readout gives the full-force stop from 2 m/s: 0.575 s over 55 cm, so the horizon must be about 6 steps or more. With a long horizon and no margin it still touches, by a fraction of a millimetre: the plan aims to touch the wall exactly and checks only every 0.1 s. A few millimetres of margin fix it.

**Challenge note:** passing settings need all three: a margin from about 2 mm up to just under 2 cm (2 cm and more parks outside the 2 cm zone); N of at least 5 with R = 0.01, 6 with R = 0.003, 7 with R = 0.001, or 8 with R = 0.0001; and R of about 0.01 or less (0.03 parks too late). For example N = 10, R = 0.001, margin 0.5 cm comes within 4 mm of the wall and is parked 5 mm from it from 1.2 s.

**Variations:** what is the shortest horizon that works for each R, and why does a more aggressive controller (small R) need a longer one? Raise the arrival speed in the code (`PARK.v0` in `engine/mpc.js`) and predict the shortest horizon from the stopping time.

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

**Variations:** find the best Stanley gain at 35 km/h and compare its worst error with pure pursuit's; on the oval at 60 km/h a 5 m lookahead is best (shorter ones weave, and 4 m even spins the car). At 80 km/h, close to the corners' grip limit of 87 km/h, no lookahead gives a clean lap: under about 13 m the car spins, and longer ones run off the outside. Discuss why a controller needs margin, not just tuning.

## 17. Speed planning

**Goals:** speed limits from curvature; braking distance from v² = v₀² − 2bd; the forward-backward sweep used in vehicle and robot motion planning; trading margin for time.

**In class:** run the defaults (60% of the grip, 0.4 g braking): clean but slow. Raise the grip to 100%: much faster. Go to 130%: the car leaves the road or spins. Compare the planned and actual speed plots: where the car cannot follow the plan, the tyres or the engine are at their limit.

**Challenge note:** a clean lap under 39 s on the dry Club circuit (accelerating at 0.3 g, top speed 120 km/h) needs 90% of the grip with braking of 0.8 g or more (38.5–38.8 s), 95% with 0.5 g or more (38.1–38.7 s), or 100% with 0.4 g or more (37.8–38.6 s). 105% passes only with gentle braking (0.3–0.5 g, 38.2–38.8 s) and spins with harder braking; 110% or more spins. The best constant speed that stays on the road is 48 km/h, a 54.3 s lap (49 km/h runs off): planning the speed is worth about 16 s, nearly a third of the lap, a point worth making explicitly.

**Variations:** find the fastest clean lap on a wet road; with 100% of the grip, how much lap time does braking at 0.4 g instead of 1 g cost, and why so little? (Most of the lap time is set by the curves, not the straights.)
