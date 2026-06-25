cmake_minimum_required(VERSION 3.20)

project(SkybridgeFlightMonitorCpp LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

set(SIMCONNECT_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/external/SimConnect")
set(SIMCONNECT_INCLUDE "${SIMCONNECT_ROOT}/include")
set(SIMCONNECT_LIB "${SIMCONNECT_ROOT}/lib/SimConnect.lib")
set(SIMCONNECT_DLL "${SIMCONNECT_ROOT}/bin/SimConnect.dll")

if(NOT EXISTS "${SIMCONNECT_INCLUDE}/SimConnect.h")
    message(FATAL_ERROR "Missing ${SIMCONNECT_INCLUDE}/SimConnect.h")
endif()

if(NOT EXISTS "${SIMCONNECT_LIB}")
    message(FATAL_ERROR "Missing ${SIMCONNECT_LIB}")
endif()

add_executable(SkybridgeFlightMonitorCpp WIN32
    src/main.cpp
    src/ModernMonitorWindow.cpp
    src/SimConnectClient.cpp
    src/LocalRecorder.cpp
    src/HttpClient.cpp
    src/MonitoringUploader.cpp
)

target_include_directories(SkybridgeFlightMonitorCpp PRIVATE
    "${SIMCONNECT_INCLUDE}"
    "${CMAKE_CURRENT_SOURCE_DIR}/src"
)

target_link_libraries(SkybridgeFlightMonitorCpp PRIVATE
    "${SIMCONNECT_LIB}"
    user32
    gdi32
    comctl32
    winhttp
    shlwapi
)

target_compile_definitions(SkybridgeFlightMonitorCpp PRIVATE
    WIN32_LEAN_AND_MEAN
    NOMINMAX
    UNICODE
    _UNICODE
    _CRT_SECURE_NO_WARNINGS
)

if(MSVC)
    target_compile_options(SkybridgeFlightMonitorCpp PRIVATE /utf-8 /EHsc /W3)
endif()

if(EXISTS "${SIMCONNECT_DLL}")
    add_custom_command(TARGET SkybridgeFlightMonitorCpp POST_BUILD
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
            "${SIMCONNECT_DLL}"
            "$<TARGET_FILE_DIR:SkybridgeFlightMonitorCpp>/SimConnect.dll"
    )
endif()
