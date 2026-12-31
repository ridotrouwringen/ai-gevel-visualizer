"use client";

import { useVisualizerStore } from '@/store/visualizer-store';
import { 
  ProductType, 
  SYSTEM_COLORS, 
  ZIPSCREEN_FABRICS, 
  AWNING_FABRICS 
} from '@/types/visualizer';
import { SunSnow, Blinds, SunDim } from 'lucide-react';

export function ProductSelector() {
  const { 
    activeProduct, 
    setActiveProduct, 
    activeSystemColor, 
    setActiveSystemColor,
    activeFabricColor,
    setActiveFabricColor, masks, selectedMaskId, selectMask, removeMask, updateMask
  } = useVisualizerStore();

  const selectedMask=masks.find(mask=>mask.id===selectedMaskId);
  const handleProductChange = (product: ProductType) => {
    setActiveProduct(product);
    if (product === 'ZIPSCREENS') setActiveFabricColor('ANTHRACITE');
    if (product === 'KNIKARMSCHERMEN') setActiveFabricColor('SAND');
  };

  return (
    <div className="flex flex-col gap-8 w-full max-w-sm bg-white p-6 border-r border-gray-200 h-full overflow-y-auto">
      <div className="space-y-4">
        <h2 className="text-lg font-semibold text-gray-900">1. Kies Product</h2>
        <div className="grid grid-cols-1 gap-3">
          <ProductCard 
            title="Rolluiken" 
            icon={<Blinds size={24} />} 
            isActive={activeProduct === 'ROLLUIKEN'}
            onClick={() => handleProductChange('ROLLUIKEN')}
          />
          <ProductCard 
            title="Zipscreens" 
            icon={<SunDim size={24} />} 
            isActive={activeProduct === 'ZIPSCREENS'}
            onClick={() => handleProductChange('ZIPSCREENS')}
          />
          <ProductCard 
            title="Knikarmschermen" 
            icon={<SunSnow size={24} />} 
            isActive={activeProduct === 'KNIKARMSCHERMEN'}
            onClick={() => handleProductChange('KNIKARMSCHERMEN')}
          />
        </div>
      </div>

      <div className="space-y-4">
        <h2 className="text-lg font-semibold text-gray-900">2. Systeemkleur</h2>
        <p className="text-xs text-gray-500 mb-2">Kast, geleiders, lamellen & onderlijst</p>
        <div className="flex flex-wrap gap-3">
          {SYSTEM_COLORS.map((color) => (
            <button
              key={color.id}
              onClick={() => setActiveSystemColor(color.id as any)}
              className={`w-10 h-10 rounded-full border-2 focus:outline-none transition-all ${
                activeSystemColor === color.id ? 'border-blue-500 scale-110 shadow-md' : 'border-gray-200 hover:scale-105'
              }`}
              style={{ backgroundColor: color.hex }}
              title={color.label}
            />
          ))}
        </div>
      </div>

      {activeProduct !== 'ROLLUIKEN' && (
        <div className="space-y-4">
          <h2 className="text-lg font-semibold text-gray-900">3. Doekkleur</h2>
          <div className="flex flex-wrap gap-3">
            {(activeProduct === 'ZIPSCREENS' ? ZIPSCREEN_FABRICS : AWNING_FABRICS).map((color) => (
              <button
                key={color.id}
                onClick={() => setActiveFabricColor(color.id as any)}
                className={`w-10 h-10 rounded-full border-2 focus:outline-none transition-all ${
                  activeFabricColor === color.id ? 'border-blue-500 scale-110 shadow-md' : 'border-gray-200 hover:scale-105'
                }`}
                style={{ backgroundColor: color.hex }}
                title={color.label}
              />
            ))}
          </div>
        </div>
      )}

      {masks.length > 0 && <div className="space-y-2">
        <h2 className="text-lg font-semibold">Selecties</h2>
        <p className="text-xs text-gray-500">Kies een selectie om de kleur of montage te wijzigen.</p>
        {masks.map((mask,index)=><div key={mask.id} className="flex gap-2">
          <button type="button" onClick={()=>selectMask(mask.id)} aria-pressed={selectedMaskId===mask.id}
            className={`flex-1 text-left border rounded p-2 text-sm ${selectedMaskId===mask.id?'bg-blue-50 border-blue-600':''}`}>
            Kozijn {index+1} · {mask.systemColor.replace('_',' ')}{mask.productType==='ROLLUIKEN'?` · ${mask.mountingMode==='IN_DE_DAG'?'in':'op'} de dag`:''}
          </button>
          <button type="button" aria-label={`Verwijder kozijn ${index+1}`} onClick={()=>removeMask(mask.id)}>×</button>
        </div>)}
        <button type="button" onClick={()=>selectMask(null)} className="text-sm text-blue-700">Nieuwe selectie</button>
        {selectedMask?.productType==='ROLLUIKEN'&&selectedMask.mountingMode==='IN_DE_DAG'&&(
          <div className="space-y-1">
            <label htmlFor="recess-depth" className="block text-sm font-medium">Geschatte neggediepte (cm, optioneel)</label>
            <input id="recess-depth" type="number" min="0" max="50" step="0.1" inputMode="decimal"
              aria-describedby="recess-depth-help" placeholder="7"
              className="w-full rounded border border-gray-300 p-2 text-sm"
              value={selectedMask.recessDepthMm===undefined?'':selectedMask.recessDepthMm/10}
              onChange={event=>{
                const cm=event.currentTarget.valueAsNumber;
                if(event.currentTarget.value===''&&!event.currentTarget.validity.badInput)
                  updateMask(selectedMask.id,{recessDepthMm:undefined});
                else if(Number.isFinite(cm)&&cm>=0&&cm<=50)
                  updateMask(selectedMask.id,{recessDepthMm:Math.round(cm*10)});
              }}/>
            <p id="recess-depth-help" className="text-xs text-gray-500">Leeg laten gebruikt 7 cm. De bak van 18 cm steekt dan 11 cm vóór de gevel uit. Een eigen maat geldt alleen voor dit kozijn.</p>
          </div>
        )}
      </div>}
      <div className="mt-auto pt-6 border-t border-gray-100">
        <p className="text-sm text-gray-600">
          <strong>Tip:</strong> Selecteer hierboven uw configuratie en klik daarna op de ramen of gevel in de foto om deze toe te passen.
        </p>
      </div>
    </div>
  );
}

function ProductCard({ title, icon, isActive, onClick }: { title: string, icon: React.ReactNode, isActive: boolean, onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-4 p-4 rounded-lg border text-left transition-all ${
        isActive 
          ? 'border-blue-600 bg-blue-50 text-blue-900 ring-1 ring-blue-600' 
          : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50'
      }`}
    >
      <div className={`${isActive ? 'text-blue-600' : 'text-gray-500'}`}>
        {icon}
      </div>
      <span className="font-medium">{title}</span>
    </button>
  );
}