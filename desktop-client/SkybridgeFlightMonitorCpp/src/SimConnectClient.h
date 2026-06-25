#pragma once

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif

#include <Windows.h>

#ifndef SIMCONNECTAPI
#define SIMCONNECTAPI extern "C" HRESULT __stdcall
#endif

#include <SimConnect.h>

#include <cstdint>
#include <optional>
#include <string>
#include <vector>

namespace sky
{
    struct AircraftIdentity
    {
        std::string title;
        std::string atcType;
        std::string atcModel;
    };

    struct RunwayGeometry
    {
        std::string id;
        std::string primaryId;
        std::string secondaryId;
        double latitude = 0.0;
        double longitude = 0.0;
        double altitudeM = 0.0;
        double headingDeg = 0.0;
        double lengthM = 0.0;
        double widthM = 0.0;
        double slopeDeg = 0.0;
        std::int32_t surface = 0;
    };

    struct AirportRunwayCatalog
    {
        std::string icao;
        double latitude = 0.0;
        double longitude = 0.0;
        double altitudeM = 0.0;
        std::vector<RunwayGeometry> runways;
    };

    struct FlightSample
    {
        double latitude = 0.0;
        double longitude = 0.0;
        double altitudeFt = 0.0;
        double groundSpeedKt = 0.0;
        double verticalSpeedFpm = 0.0;
        double headingTrueDeg = 0.0;
        bool onGround = false;
        bool onAnyRunway = false;
        double gearHandlePosition = 0.0;
        double gearTotalPctExtended = 1.0;

        int flapsHandleIndex = 0;
        double flapsLeftPercent = 0.0;
        double flapsRightPercent = 0.0;

        double gForce = 1.0;

        bool engine1Running = false;
        bool engine2Running = false;
        bool engine3Running = false;
        bool engine4Running = false;
        bool enginesRunning = false;

        std::string phase;
    };

    class SimConnectClient
    {
    public:
        ~SimConnectClient();

        bool Connect();
        void Disconnect();

        bool RequestAircraftIdentity();
        bool RequestSampleLoop();
        bool RequestAirportRunways(const std::string& icao);
        bool RequestNearestAirportRunways();
        void PollOnce();

        bool IsConnected() const { return simConnect_ != nullptr; }
        bool QuitRequested() const { return quitRequested_; }

        std::optional<AircraftIdentity> LatestIdentity() const { return latestIdentity_; }
        std::optional<FlightSample> LatestSample() const { return latestSample_; }
        std::optional<AirportRunwayCatalog> LatestAirportRunways() const { return latestAirportRunways_; }
        std::uint64_t AirportRunwayCatalogGeneration() const { return airportRunwayCatalogGeneration_; }
        bool LatestAirportRunwaysNearCurrentPosition(double maxDistanceNm) const;

    private:
        enum DataDefinitionId
        {
            DefAircraftIdentity = 1,
            DefSample = 2,
            DefAirportFacility = 3
        };

        enum DataRequestId
        {
            ReqAircraftIdentity = 1,
            ReqSample = 2,
            ReqNearbyAirports = 3,
            ReqAirportFacility = 4
        };

#pragma pack(push, 1)
        struct AircraftIdentityRaw
        {
            char title[256];
            char atcType[32];
            char atcModel[32];
        };

        struct SampleRaw
        {
            double latitude;
            double longitude;
            double altitudeFt;
            double groundSpeedKt;
            double verticalSpeedFpm;
            double headingTrueDeg;
            double onGround;
            double onAnyRunway;
            double gearHandlePosition;
            double gearTotalPctExtended;

            double flapsHandleIndex;
            double flapsLeftPercent;
            double flapsRightPercent;

            double gForce;

            double engine1Combustion;
            double engine2Combustion;
            double engine3Combustion;
            double engine4Combustion;
        };

        struct AirportFacilityRaw
        {
            double latitude;
            double longitude;
            double altitudeM;
        };

        struct RunwayFacilityRaw
        {
            double latitude;
            double longitude;
            double altitudeM;
            float headingDeg;
            float lengthM;
            float widthM;
            float slopeDeg;
            std::int32_t surface;
            std::int32_t primaryNumber;
            std::int32_t primaryDesignator;
            std::int32_t secondaryNumber;
            std::int32_t secondaryDesignator;
        };
#pragma pack(pop)

        struct NearbyAirportCandidate
        {
            std::string icao;
            double latitude = 0.0;
            double longitude = 0.0;
            double distanceNm = 0.0;
        };

        static void CALLBACK DispatchProc(SIMCONNECT_RECV* data, DWORD dataSize, void* context);
        void HandleDispatch(SIMCONNECT_RECV* data);

        bool AddDataDefinitions();
        bool AddFacilityDefinition();
        static std::string SafeString(const char* value, size_t maxLen);
        static std::string InferPhase(const FlightSample& sample);
        static std::string RunwayEndId(std::int32_t number, std::int32_t designator);
        static double HaversineNm(double lat1, double lon1, double lat2, double lon2);

        HANDLE simConnect_ = nullptr;
        bool definitionsAdded_ = false;
        bool sampleLoopStarted_ = false;
        bool quitRequested_ = false;

        std::optional<AircraftIdentity> latestIdentity_;
        std::optional<FlightSample> latestSample_;
        std::optional<AirportRunwayCatalog> latestAirportRunways_;
        AirportRunwayCatalog pendingAirportRunways_;
        std::string pendingFacilityIcao_;
        std::optional<NearbyAirportCandidate> nearestAirportCandidate_;
        std::uint64_t airportRunwayCatalogGeneration_ = 0;
    };
}
