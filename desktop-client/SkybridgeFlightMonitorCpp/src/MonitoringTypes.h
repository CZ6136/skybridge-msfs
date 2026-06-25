#pragma once
#include <string>
#include <vector>
namespace sky {
struct AircraftIdentity { std::string title, atcType, atcModel; };
struct FlightSample { std::string timestamp, phase; double latitude=0, longitude=0, altitudeFt=0, groundSpeedKt=0, verticalSpeedFpm=0, headingTrueDeg=0, gForce=0, airspeedKt=0, fuelKg=0; bool onGround=false; bool onAnyRunway=false; double gearHandlePosition=0, gearTotalPctExtended=1; int flapsHandleIndex=0; double flapsLeftPercent=0, flapsRightPercent=0; bool engine1Running=false, engine2Running=false, engine3Running=false, engine4Running=false, enginesRunning=false; };
struct TouchdownData { bool valid=false; double latitude=0, longitude=0, rateFpm=0, gForce=0, groundSpeedKt=0, headingDeg=0; std::string timestamp; };
}
