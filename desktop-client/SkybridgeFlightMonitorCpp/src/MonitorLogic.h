#pragma once
#include "MonitoringTypes.h"
#include <string>
namespace sky { std::string BuildStartPayload(const std::string& dispatchId,const std::string& reg,const AircraftIdentity& id); std::string BuildPositionPayload(const std::string& sessionId,const FlightSample& s); std::string BuildCompletePayload(const std::string& sessionId,const AircraftIdentity& id,const TouchdownData& td,bool engineShutdown,const std::string& samples,const std::string& events); }
