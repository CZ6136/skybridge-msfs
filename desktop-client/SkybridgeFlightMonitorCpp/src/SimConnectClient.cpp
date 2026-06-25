#include "SimConnectClient.h"

#include <algorithm>
#include <cctype>
#include <cmath>
#include <iomanip>
#include <limits>
#include <sstream>

namespace sky
{
    namespace
    {
        constexpr double Pi = 3.14159265358979323846;

        bool Failed(HRESULT hr)
        {
            return FAILED(hr);
        }

        std::string NormalizeIcao(std::string value)
        {
            value.erase(std::remove_if(value.begin(), value.end(), [](unsigned char ch)
            {
                return std::isspace(ch) != 0;
            }), value.end());
            std::transform(value.begin(), value.end(), value.begin(), [](unsigned char ch)
            {
                return static_cast<char>(std::toupper(ch));
            });
            return value;
        }
    }

    SimConnectClient::~SimConnectClient()
    {
        Disconnect();
    }

    bool SimConnectClient::Connect()
    {
        if (simConnect_) return true;

        const HRESULT hr = SimConnect_Open(&simConnect_, "Skybridge Flight Monitor", nullptr, 0, nullptr, 0);
        if (Failed(hr))
        {
            simConnect_ = nullptr;
            return false;
        }

        definitionsAdded_ = false;
        sampleLoopStarted_ = false;
        quitRequested_ = false;
        nearestAirportCandidate_.reset();
        pendingFacilityIcao_.clear();
        pendingAirportRunways_ = {};
        return AddDataDefinitions();
    }

    void SimConnectClient::Disconnect()
    {
        if (simConnect_)
        {
            SimConnect_Close(simConnect_);
            simConnect_ = nullptr;
        }
        definitionsAdded_ = false;
        sampleLoopStarted_ = false;
        nearestAirportCandidate_.reset();
        pendingFacilityIcao_.clear();
        pendingAirportRunways_ = {};
    }

    bool SimConnectClient::AddDataDefinitions()
    {
        if (!simConnect_) return false;
        if (definitionsAdded_) return true;

        HRESULT hr = S_OK;

        hr = SimConnect_AddToDataDefinition(simConnect_, DefAircraftIdentity, "TITLE", nullptr, SIMCONNECT_DATATYPE_STRING256);
        if (Failed(hr)) return false;
        hr = SimConnect_AddToDataDefinition(simConnect_, DefAircraftIdentity, "ATC TYPE", nullptr, SIMCONNECT_DATATYPE_STRING32);
        if (Failed(hr)) return false;
        hr = SimConnect_AddToDataDefinition(simConnect_, DefAircraftIdentity, "ATC MODEL", nullptr, SIMCONNECT_DATATYPE_STRING32);
        if (Failed(hr)) return false;

        hr = SimConnect_AddToDataDefinition(simConnect_, DefSample, "PLANE LATITUDE", "degrees", SIMCONNECT_DATATYPE_FLOAT64);
        if (Failed(hr)) return false;
        hr = SimConnect_AddToDataDefinition(simConnect_, DefSample, "PLANE LONGITUDE", "degrees", SIMCONNECT_DATATYPE_FLOAT64);
        if (Failed(hr)) return false;
        hr = SimConnect_AddToDataDefinition(simConnect_, DefSample, "PLANE ALTITUDE", "feet", SIMCONNECT_DATATYPE_FLOAT64);
        if (Failed(hr)) return false;
        hr = SimConnect_AddToDataDefinition(simConnect_, DefSample, "GROUND VELOCITY", "knots", SIMCONNECT_DATATYPE_FLOAT64);
        if (Failed(hr)) return false;
        hr = SimConnect_AddToDataDefinition(simConnect_, DefSample, "VERTICAL SPEED", "feet per minute", SIMCONNECT_DATATYPE_FLOAT64);
        if (Failed(hr)) return false;
        hr = SimConnect_AddToDataDefinition(simConnect_, DefSample, "PLANE HEADING DEGREES TRUE", "degrees", SIMCONNECT_DATATYPE_FLOAT64);
        if (Failed(hr)) return false;
        hr = SimConnect_AddToDataDefinition(simConnect_, DefSample, "SIM ON GROUND", "Bool", SIMCONNECT_DATATYPE_FLOAT64);
        if (Failed(hr)) return false;
        // SimConnect simulation variable. This is independent from the in-game ATC system.
        hr = SimConnect_AddToDataDefinition(simConnect_, DefSample, "ON ANY RUNWAY", "Bool", SIMCONNECT_DATATYPE_FLOAT64);
        if (Failed(hr)) return false;
        hr = SimConnect_AddToDataDefinition(simConnect_, DefSample, "GEAR HANDLE POSITION", "Bool", SIMCONNECT_DATATYPE_FLOAT64);
        if (Failed(hr)) return false;
        hr = SimConnect_AddToDataDefinition(simConnect_, DefSample, "GEAR TOTAL PCT EXTENDED", "Percent", SIMCONNECT_DATATYPE_FLOAT64);
        if (Failed(hr)) return false;

        hr = SimConnect_AddToDataDefinition(simConnect_, DefSample, "FLAPS HANDLE INDEX", "Number", SIMCONNECT_DATATYPE_FLOAT64);
        if (Failed(hr)) return false;
        hr = SimConnect_AddToDataDefinition(simConnect_, DefSample, "TRAILING EDGE FLAPS LEFT PERCENT", "Percent", SIMCONNECT_DATATYPE_FLOAT64);
        if (Failed(hr)) return false;
        hr = SimConnect_AddToDataDefinition(simConnect_, DefSample, "TRAILING EDGE FLAPS RIGHT PERCENT", "Percent", SIMCONNECT_DATATYPE_FLOAT64);
        if (Failed(hr)) return false;

        hr = SimConnect_AddToDataDefinition(simConnect_, DefSample, "G FORCE", "GForce", SIMCONNECT_DATATYPE_FLOAT64);
        if (Failed(hr)) return false;

        hr = SimConnect_AddToDataDefinition(simConnect_, DefSample, "GENERAL ENG COMBUSTION:1", "Bool", SIMCONNECT_DATATYPE_FLOAT64);
        if (Failed(hr)) return false;
        hr = SimConnect_AddToDataDefinition(simConnect_, DefSample, "GENERAL ENG COMBUSTION:2", "Bool", SIMCONNECT_DATATYPE_FLOAT64);
        if (Failed(hr)) return false;
        hr = SimConnect_AddToDataDefinition(simConnect_, DefSample, "GENERAL ENG COMBUSTION:3", "Bool", SIMCONNECT_DATATYPE_FLOAT64);
        if (Failed(hr)) return false;
        hr = SimConnect_AddToDataDefinition(simConnect_, DefSample, "GENERAL ENG COMBUSTION:4", "Bool", SIMCONNECT_DATATYPE_FLOAT64);
        if (Failed(hr)) return false;

        if (!AddFacilityDefinition()) return false;

        definitionsAdded_ = true;
        return true;
    }

    bool SimConnectClient::AddFacilityDefinition()
    {
        const char* fields[] = {
            "OPEN AIRPORT",
            "LATITUDE",
            "LONGITUDE",
            "ALTITUDE",
            "OPEN RUNWAY",
            "LATITUDE",
            "LONGITUDE",
            "ALTITUDE",
            "HEADING",
            "LENGTH",
            "WIDTH",
            "SLOPE",
            "SURFACE",
            "PRIMARY_NUMBER",
            "PRIMARY_DESIGNATOR",
            "SECONDARY_NUMBER",
            "SECONDARY_DESIGNATOR",
            "CLOSE RUNWAY",
            "CLOSE AIRPORT"
        };

        for (const char* field : fields)
        {
            if (Failed(SimConnect_AddToFacilityDefinition(simConnect_, DefAirportFacility, field)))
            {
                return false;
            }
        }
        return true;
    }

    bool SimConnectClient::RequestAircraftIdentity()
    {
        if (!simConnect_ && !Connect()) return false;
        const HRESULT hr = SimConnect_RequestDataOnSimObject(
            simConnect_, ReqAircraftIdentity, DefAircraftIdentity, SIMCONNECT_OBJECT_ID_USER, SIMCONNECT_PERIOD_ONCE);
        return !Failed(hr);
    }

    bool SimConnectClient::RequestSampleLoop()
    {
        if (!simConnect_ && !Connect()) return false;
        const HRESULT hr = SimConnect_RequestDataOnSimObject(
            simConnect_,
            ReqSample,
            DefSample,
            SIMCONNECT_OBJECT_ID_USER,
            SIMCONNECT_PERIOD_SECOND,
            SIMCONNECT_DATA_REQUEST_FLAG_DEFAULT,
            0,
            1,
            0);
        sampleLoopStarted_ = !Failed(hr);
        return sampleLoopStarted_;
    }

    bool SimConnectClient::RequestAirportRunways(const std::string& icao)
    {
        if (!simConnect_ && !Connect()) return false;
        const std::string normalized = NormalizeIcao(icao);
        if (normalized.empty()) return false;

        pendingFacilityIcao_ = normalized;
        pendingAirportRunways_ = {};
        pendingAirportRunways_.icao = normalized;

        const HRESULT hr = SimConnect_RequestFacilityData(
            simConnect_, DefAirportFacility, ReqAirportFacility, normalized.c_str(), "");
        if (Failed(hr))
        {
            pendingFacilityIcao_.clear();
            pendingAirportRunways_ = {};
            return false;
        }
        return true;
    }

    bool SimConnectClient::RequestNearestAirportRunways()
    {
        if (!simConnect_ && !Connect()) return false;
        if (!latestSample_) return false;
        nearestAirportCandidate_.reset();
        return !Failed(SimConnect_RequestFacilitiesList_EX1(
            simConnect_, SIMCONNECT_FACILITY_LIST_TYPE_AIRPORT, ReqNearbyAirports));
    }

    bool SimConnectClient::LatestAirportRunwaysNearCurrentPosition(double maxDistanceNm) const
    {
        if (!latestSample_ || !latestAirportRunways_) return false;
        return HaversineNm(
            latestSample_->latitude,
            latestSample_->longitude,
            latestAirportRunways_->latitude,
            latestAirportRunways_->longitude) <= maxDistanceNm;
    }

    void SimConnectClient::PollOnce()
    {
        if (simConnect_)
        {
            SimConnect_CallDispatch(simConnect_, DispatchProc, this);
        }
    }

    void CALLBACK SimConnectClient::DispatchProc(SIMCONNECT_RECV* data, DWORD, void* context)
    {
        if (data && context)
        {
            static_cast<SimConnectClient*>(context)->HandleDispatch(data);
        }
    }

    void SimConnectClient::HandleDispatch(SIMCONNECT_RECV* data)
    {
        switch (data->dwID)
        {
        case SIMCONNECT_RECV_ID_SIMOBJECT_DATA:
        {
            auto* objectData = reinterpret_cast<SIMCONNECT_RECV_SIMOBJECT_DATA*>(data);
            if (objectData->dwRequestID == ReqAircraftIdentity)
            {
                const auto* raw = reinterpret_cast<const AircraftIdentityRaw*>(&objectData->dwData);
                latestIdentity_ = AircraftIdentity{
                    SafeString(raw->title, sizeof(raw->title)),
                    SafeString(raw->atcType, sizeof(raw->atcType)),
                    SafeString(raw->atcModel, sizeof(raw->atcModel))
                };
            }
            else if (objectData->dwRequestID == ReqSample)
            {
                const auto* raw = reinterpret_cast<const SampleRaw*>(&objectData->dwData);
                FlightSample sample;
                sample.latitude = raw->latitude;
                sample.longitude = raw->longitude;
                sample.altitudeFt = raw->altitudeFt;
                sample.groundSpeedKt = raw->groundSpeedKt;
                sample.verticalSpeedFpm = raw->verticalSpeedFpm;
                sample.headingTrueDeg = raw->headingTrueDeg;
                sample.onGround = raw->onGround > 0.5;
                sample.onAnyRunway = raw->onAnyRunway > 0.5;
                sample.gearHandlePosition = raw->gearHandlePosition;
                sample.gearTotalPctExtended = raw->gearTotalPctExtended;
                sample.flapsHandleIndex = static_cast<int>(std::lround(raw->flapsHandleIndex));
                sample.flapsLeftPercent = raw->flapsLeftPercent;
                sample.flapsRightPercent = raw->flapsRightPercent;
                sample.gForce = raw->gForce;
                sample.engine1Running = raw->engine1Combustion > 0.5;
                sample.engine2Running = raw->engine2Combustion > 0.5;
                sample.engine3Running = raw->engine3Combustion > 0.5;
                sample.engine4Running = raw->engine4Combustion > 0.5;
                sample.enginesRunning = sample.engine1Running || sample.engine2Running || sample.engine3Running || sample.engine4Running;
                sample.phase = InferPhase(sample);
                latestSample_ = sample;
            }
            break;
        }
        case SIMCONNECT_RECV_ID_AIRPORT_LIST:
        {
            auto* list = reinterpret_cast<SIMCONNECT_RECV_AIRPORT_LIST*>(data);
            if (list->dwRequestID != ReqNearbyAirports || !latestSample_) break;

            for (DWORD i = 0; i < list->dwArraySize; ++i)
            {
                const auto& item = list->rgData[i];
                const std::string icao = NormalizeIcao(SafeString(item.Ident, sizeof(item.Ident)));
                if (icao.empty()) continue;
                const double distanceNm = HaversineNm(
                    latestSample_->latitude,
                    latestSample_->longitude,
                    item.Latitude,
                    item.Longitude);
                if (!nearestAirportCandidate_ || distanceNm < nearestAirportCandidate_->distanceNm)
                {
                    nearestAirportCandidate_ = NearbyAirportCandidate{ icao, item.Latitude, item.Longitude, distanceNm };
                }
            }

            if (list->dwOutOf == 0 || list->dwEntryNumber + 1 >= list->dwOutOf)
            {
                const auto nearest = nearestAirportCandidate_;
                nearestAirportCandidate_.reset();
                if (nearest && nearest->distanceNm <= 30.0)
                {
                    RequestAirportRunways(nearest->icao);
                }
            }
            break;
        }
        case SIMCONNECT_RECV_ID_FACILITY_DATA:
        {
            auto* facility = reinterpret_cast<SIMCONNECT_RECV_FACILITY_DATA*>(data);
            if (facility->UserRequestId != ReqAirportFacility || pendingFacilityIcao_.empty()) break;

            if (facility->Type == SIMCONNECT_FACILITY_DATA_AIRPORT)
            {
                const auto* raw = reinterpret_cast<const AirportFacilityRaw*>(&facility->Data);
                pendingAirportRunways_.icao = pendingFacilityIcao_;
                pendingAirportRunways_.latitude = raw->latitude;
                pendingAirportRunways_.longitude = raw->longitude;
                pendingAirportRunways_.altitudeM = raw->altitudeM;
            }
            else if (facility->Type == SIMCONNECT_FACILITY_DATA_RUNWAY)
            {
                const auto* raw = reinterpret_cast<const RunwayFacilityRaw*>(&facility->Data);
                RunwayGeometry runway;
                runway.primaryId = RunwayEndId(raw->primaryNumber, raw->primaryDesignator);
                runway.secondaryId = RunwayEndId(raw->secondaryNumber, raw->secondaryDesignator);
                runway.id = runway.primaryId;
                if (!runway.secondaryId.empty())
                {
                    if (!runway.id.empty()) runway.id += "/";
                    runway.id += runway.secondaryId;
                }
                runway.latitude = raw->latitude;
                runway.longitude = raw->longitude;
                runway.altitudeM = raw->altitudeM;
                runway.headingDeg = raw->headingDeg;
                runway.lengthM = raw->lengthM;
                runway.widthM = raw->widthM;
                runway.slopeDeg = raw->slopeDeg;
                runway.surface = raw->surface;
                if (runway.lengthM >= 150.0 && runway.widthM >= 3.0)
                {
                    pendingAirportRunways_.runways.push_back(runway);
                }
            }
            break;
        }
        case SIMCONNECT_RECV_ID_FACILITY_DATA_END:
        {
            auto* end = reinterpret_cast<SIMCONNECT_RECV_FACILITY_DATA_END*>(data);
            if (end->RequestId == ReqAirportFacility && !pendingFacilityIcao_.empty())
            {
                if (!pendingAirportRunways_.runways.empty())
                {
                    latestAirportRunways_ = pendingAirportRunways_;
                    ++airportRunwayCatalogGeneration_;
                }
                pendingFacilityIcao_.clear();
                pendingAirportRunways_ = {};
            }
            break;
        }
        case SIMCONNECT_RECV_ID_QUIT:
            quitRequested_ = true;
            break;
        default:
            break;
        }
    }

    std::string SimConnectClient::SafeString(const char* value, size_t maxLen)
    {
        size_t len = 0;
        while (len < maxLen && value && value[len] != '\0') ++len;
        return value ? std::string(value, len) : std::string();
    }

    std::string SimConnectClient::RunwayEndId(std::int32_t number, std::int32_t designator)
    {
        std::string base;
        if (number >= 1 && number <= 36)
        {
            std::ostringstream oss;
            oss << std::setw(2) << std::setfill('0') << number;
            base = oss.str();
        }
        else
        {
            switch (number)
            {
            case 37: base = "N"; break;
            case 38: base = "NE"; break;
            case 39: base = "E"; break;
            case 40: base = "SE"; break;
            case 41: base = "S"; break;
            case 42: base = "SW"; break;
            case 43: base = "W"; break;
            case 44: base = "NW"; break;
            default: return {};
            }
        }

        switch (designator)
        {
        case 1: base += "L"; break;
        case 2: base += "R"; break;
        case 3: base += "C"; break;
        case 4: base += "W"; break;
        case 5: base += "A"; break;
        case 6: base += "B"; break;
        default: break;
        }
        return base;
    }

    double SimConnectClient::HaversineNm(double lat1, double lon1, double lat2, double lon2)
    {
        constexpr double earthRadiusNm = 3440.065;
        const double dLat = (lat2 - lat1) * Pi / 180.0;
        const double dLon = (lon2 - lon1) * Pi / 180.0;
        const double rLat1 = lat1 * Pi / 180.0;
        const double rLat2 = lat2 * Pi / 180.0;
        const double a = std::sin(dLat / 2.0) * std::sin(dLat / 2.0)
            + std::cos(rLat1) * std::cos(rLat2) * std::sin(dLon / 2.0) * std::sin(dLon / 2.0);
        return 2.0 * earthRadiusNm * std::atan2(std::sqrt(a), std::sqrt(std::max(0.0, 1.0 - a)));
    }

    std::string SimConnectClient::InferPhase(const FlightSample& sample)
    {
        if (sample.onGround)
        {
            if (!sample.enginesRunning && sample.groundSpeedKt < 2.0) return "PARKED";
            if (sample.groundSpeedKt < 35.0) return "TAXI";
            return "TAKEOFF";
        }
        if (sample.altitudeFt < 1500.0 && sample.verticalSpeedFpm > 100.0) return "TAKEOFF";
        if (sample.altitudeFt < 3000.0 && sample.verticalSpeedFpm < -150.0) return "LANDING";
        if (sample.verticalSpeedFpm > 500.0) return "CLIMB";
        if (sample.verticalSpeedFpm < -500.0) return "DESCENT";
        return "CRUISE";
    }
}
