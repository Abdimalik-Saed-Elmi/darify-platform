import React from 'react';
import { Plane, Clock, MapPin, User, Calendar, Shield } from 'lucide-react';
import Barcode from 'react-barcode';

interface Props {
  passengerName?: string;
  fromCity?: string;
  toCity?: string;
  boardingTime?: string;
  gate?: string;
  flight?: string;
  seat?: string;
  date?: string;
}

const BoardingPass = (props: Props) => {
  const {
    passengerName = 'JULIANA SILVA',
    fromCity = 'FAUGET CITY',
    toCity = 'BORCELLE CITY',
    boardingTime = '20.00',
    gate = 'A5',
    flight = 'AB 1234',
    seat = '20B',
    date = '11 MAY'
  } = props;

  const fromCode = fromCity.substring(0, 3).toUpperCase();
  const toCode = toCity.substring(0, 3).toUpperCase();

  return (
    <div className="relative w-[203mm] h-[76mm] bg-white font-sans shadow-lg rounded-lg overflow-hidden mx-auto border border-gray-200">
      {/* Security pattern background */}
      <div className="absolute inset-0 opacity-[0.02] pointer-events-none"
        style={{ backgroundImage: 'repeating-linear-gradient(45deg, #000 0px, #000 1px, transparent 1px, transparent 10px)' }} />

      <div className="flex h-full">
        {/* Left Section */}
        <div className="flex-[3] flex border-r border-dashed border-gray-300 relative">
          {/* Airline Header */}
          <div
            className="absolute top-0 left-0 right-0 h-14 px-5 py-2 flex items-center justify-between"
            style={{
              background: 'linear-gradient(to right, #0f172a, #1e3a8a)',
            }}
          >
            <div className="flex items-center gap-3">
              <div className="bg-white rounded-full p-1.5">
                <Plane className="w-6 h-6 text-blue-800" fill="currentColor" strokeWidth={0.5} />
              </div>
              <span className="text-white font-bold text-lg tracking-widest">SKYLINE AIRLINES</span>
            </div>
            <div className="flex flex-col items-end">
              <div className="bg-white/20 backdrop-blur-sm px-3 py-1 rounded text-white text-xs font-bold">
                BOARDING PASS
              </div>
              <div className="text-white/70 text-[9px] mt-0.5">ELECTRONIC TICKET · VALIDATED</div>
            </div>
          </div>

          {/* Main Content */}
          <div className="pt-16 px-5 flex w-full">
            <div className="flex-[2] flex flex-col justify-between">
              <div>
                <div className="mb-5 pb-3 border-b border-gray-100">
                  <div className="flex items-center mb-1 gap-1.5">
                    <User className="w-3 h-3 text-blue-800" />
                    <div className="text-xs text-blue-800 font-semibold">PASSENGER NAME</div>
                  </div>
                  <div className="text-lg font-bold tracking-wide">{passengerName}</div>
                  <div className="text-[10px] mt-1 text-gray-500">ID REQUIRED · TICKET #87612345</div>
                </div>

                <div className="flex mb-2">
                  <div className="flex-1 pr-6">
                    <div className="flex items-center mb-1 gap-1.5">
                      <MapPin className="w-3 h-3 text-blue-800" />
                      <div className="text-xs text-blue-800 font-semibold">FROM</div>
                    </div>
                    <div className="text-xl font-bold tracking-wider">{fromCode}</div>
                    <div className="text-xs">{fromCity}</div>
                  </div>
                  <div className="w-10 flex items-center justify-center">
                    <div className="h-px w-full bg-gradient-to-r from-transparent via-gray-300 to-transparent relative">
                      <Plane className="absolute -top-2 left-1/2 transform -translate-x-1/2 w-4 h-4 text-blue-800" />
                    </div>
                  </div>
                  <div className="flex-1 pl-6">
                    <div className="flex items-center mb-1 gap-1.5">
                      <MapPin className="w-3 h-3 text-blue-800" />
                      <div className="text-xs text-blue-800 font-semibold">TO</div>
                    </div>
                    <div className="text-xl font-bold tracking-wider">{toCode}</div>
                    <div className="text-xs">{toCity}</div>
                  </div>
                </div>
              </div>

              {/* Date and Flight - moved up and visible */}
              <div className="flex gap-6 mb-0.5">
                <div>
                  <div className="flex items-center mb-1 gap-1.5">
                    <Calendar className="w-3 h-3 text-blue-800" />
                    <div className="text-xs text-blue-800 font-semibold">DATE</div>
                  </div>
                  <div className="text-lg font-bold">{date}</div>
                </div>
                <div>
                  <div className="flex items-center mb-0.5 gap-1.5">
                    <Shield className="w-3 h-3 text-blue-800" />
                    <div className="text-xs text-blue-800 font-semibold">FLIGHT</div>
                  </div>
                  <div className="text-lg font-bold">{flight}</div>
                </div>
              </div>
            </div>

            <div className="flex-1 border-l border-gray-100 pl-5 flex flex-col justify-between">
              <div>
                <div className="mb-4">
                  <div className="flex items-center mb-1 gap-1.5">
                    <Clock className="w-3 h-3 text-blue-800" />
                    <div className="text-xs text-blue-800 font-semibold">BOARDING TIME</div>
                  </div>
                  <div className="text-lg font-bold">{boardingTime}</div>
                </div>

                <div className="mb-4">
                  <div className="flex items-center mb-1 gap-1.5">
                    <MapPin className="w-3 h-3 text-blue-800" />
                    <div className="text-xs text-blue-800 font-semibold">GATE</div>
                  </div>
                  <div className="text-lg font-bold">{gate}</div>
                </div>

                <div>
                  <div className="flex items-center mb-1 gap-1.5">
                    <User className="w-3 h-3 text-blue-800" />
                    <div className="text-xs text-blue-800 font-semibold">SEAT</div>
                  </div>
                  <div className="text-lg font-bold">{seat}</div>
                  <div className="inline-block mt-1 bg-blue-100 text-blue-800 px-2 py-0.5 text-xs font-medium rounded">
                    {seat.includes('A') || seat.includes('F') ? 'WINDOW' :
                      seat.includes('B') || seat.includes('E') ? 'MIDDLE' : 'AISLE'}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Watermark */}
          <div className="absolute inset-0 flex items-center justify-center opacity-[0.02] pointer-events-none">
            <div className="border-2 border-black rounded-full p-8">
              <Plane className="w-40 h-40" strokeWidth={0.5} />
            </div>
          </div>
        </div>

        {/* Right Stub */}
        <div className="flex-1 relative bg-gray-50">
          <div
            className="absolute top-0 right-0 left-0 h-14 px-3 py-2 flex items-center justify-between"
            style={{
              background: 'linear-gradient(to right, #0f172a, #1e3a8a)',
            }}
          >
            <div className="bg-white rounded-full p-1">
              <Plane className="w-4 h-4 text-blue-800" fill="currentColor" strokeWidth={0.5} />
            </div>
            <div className="text-white text-xs font-bold">BOARDING STUB</div>
          </div>

          <div className="pt-16 px-3 pb-2 flex flex-col items-center h-full justify-between">
            <div className="text-center mb-1 mt-2">
              <div className="text-[10px] text-blue-800 font-semibold">FLIGHT</div>
              <div className="text-sm font-bold">{flight}</div>
            </div>

            <div className="flex items-center gap-1 mb-2 bg-blue-50 w-full justify-center py-1 rounded">
              <span className="text-sm font-bold">{fromCode}</span>
              <Plane className="w-3 h-3 mx-1 text-blue-800" />
              <span className="text-sm font-bold">{toCode}</span>
            </div>

            <div className="text-center mb-2">
              <div className="text-[10px] text-blue-800 font-semibold">SEAT</div>
              <div className="text-sm font-bold">{seat}</div>
              <div className="text-[10px] mt-0.5 text-gray-500">{date}</div>
            </div>

            {/* Barcode */}
            <div className="bg-white p-2 rounded w-full border border-gray-100">
              <Barcode
                value={`${flight}${seat}${date.replace(/\s/g, '')}`}
                width={0.9}
                height={30}
                fontSize={10}
                displayValue={false}
                margin={5}
                background="white"
                lineColor="black"
                renderer="svg"
              />
              <div className="text-center text-[8px] text-gray-500 mt-1">{flight}{seat}{date.replace(/\s/g, '')}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default BoardingPass;
