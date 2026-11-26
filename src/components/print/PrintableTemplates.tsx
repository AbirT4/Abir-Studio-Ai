import React from 'react';
import { CVData, CvTemplateMode, PosTransaction, ShopProfile } from '../../types/studio';
import { formatTakaInWords } from '../../utils/bdHelpers';

export const CvPrintableSheet: React.FC<{
  data: CVData;
  template?: CvTemplateMode;
}> = ({ data, template = 'job_cv' }) => {
  if (template === 'biodata') {
    return (
      <div className="bg-white text-slate-900 p-8 sm:p-10 text-[12px] leading-relaxed font-sans max-w-[794px] mx-auto border border-slate-200">
        {/* Biodata Header */}
        <div className="flex items-start justify-between gap-6 border-b-2 border-[#0F4C81] pb-4">
          <div className="space-y-1">
            <div className="text-[10px] font-bold tracking-widest text-[#0F4C81] uppercase">
              Marriage Biodata
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {data.fullName || 'CANDIDATE FULL NAME'}
            </h1>
            {data.occupation && (
              <p className="text-xs font-semibold text-slate-700">{data.occupation}</p>
            )}
            <p className="text-slate-600">{data.presentAddress || 'Present Address'}</p>
            <div className="flex flex-wrap gap-x-4 gap-y-0.5 pt-1 text-slate-700 font-mono text-[11px]">
              <span>Contact: {data.phone || '+880 1XXX-XXXXXX'}</span>
              {data.email && <span>Email: {data.email}</span>}
            </div>
          </div>

          <div className="h-[135px] w-[110px] shrink-0 overflow-hidden border border-slate-400 bg-slate-50 flex items-center justify-center">
            {data.photoUrl ? (
              <img
                src={data.photoUrl}
                alt="Candidate"
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="text-[10px] text-slate-400 text-center px-2">
                Candidate Photo
              </span>
            )}
          </div>
        </div>

        {/* Personal & Family Details */}
        <section className="mt-5">
          <h2 className="border-b border-slate-300 bg-slate-100 px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-[#0F4C81]">
            Personal &amp; Family Details
          </h2>
          <div className="mt-2.5 grid grid-cols-2 gap-x-6 gap-y-2 text-[11.5px]">
            <div>
              <span className="font-semibold text-slate-700">Date of Birth:</span>{' '}
              <span className="font-mono">{data.dob || '—'}</span>
            </div>
            <div>
              <span className="font-semibold text-slate-700">Height:</span>{' '}
              <span>{data.height || "5' 7\""}</span>
            </div>
            <div>
              <span className="font-semibold text-slate-700">Occupation:</span>{' '}
              <span>{data.occupation || 'Service / Business'}</span>
            </div>
            <div>
              <span className="font-semibold text-slate-700">Blood Group:</span>{' '}
              <span className="font-mono">{data.bloodGroup || '—'}</span>
            </div>
            <div>
              <span className="font-semibold text-slate-700">Religion:</span>{' '}
              <span>{data.religion || '—'}</span>
            </div>
            <div>
              <span className="font-semibold text-slate-700">Marital Status:</span>{' '}
              <span>{data.maritalStatus || 'Unmarried'}</span>
            </div>
            <div>
              <span className="font-semibold text-slate-700">Father&apos;s Name:</span>{' '}
              <span>{data.fatherName || '—'}</span>
            </div>
            <div>
              <span className="font-semibold text-slate-700">Mother&apos;s Name:</span>{' '}
              <span>{data.motherName || '—'}</span>
            </div>
            <div>
              <span className="font-semibold text-slate-700">Nationality:</span>{' '}
              <span>{data.nationality || 'Bangladeshi'}</span>
            </div>
            <div>
              <span className="font-semibold text-slate-700">NID / Birth Reg:</span>{' '}
              <span className="font-mono">{data.nidNo || '—'}</span>
            </div>
          </div>
        </section>

        {/* Educational Qualifications */}
        <section className="mt-5">
          <h2 className="border-b border-slate-300 bg-slate-100 px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-[#0F4C81]">
            Educational Qualifications
          </h2>
          <table className="mt-2.5 w-full border-collapse border border-slate-300 text-left text-[11.5px]">
            <thead>
              <tr className="bg-slate-50 text-slate-900">
                <th className="border border-slate-300 px-2 py-1.5 font-semibold">Exam / Degree</th>
                <th className="border border-slate-300 px-2 py-1.5 font-semibold">Subject / Group</th>
                <th className="border border-slate-300 px-2 py-1.5 font-semibold">Institution / Board</th>
                <th className="border border-slate-300 px-2 py-1.5 font-semibold text-center">Year</th>
                <th className="border border-slate-300 px-2 py-1.5 font-semibold text-center">Result</th>
              </tr>
            </thead>
            <tbody>
              {data.educations.map((row) => (
                <tr key={row.id}>
                  <td className="border border-slate-300 px-2 py-1.5 font-medium">{row.exam}</td>
                  <td className="border border-slate-300 px-2 py-1.5">{row.group}</td>
                  <td className="border border-slate-300 px-2 py-1.5">{row.board}</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-center font-mono tabular-nums">{row.year}</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-center font-mono tabular-nums">{row.gpa}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {/* About & Additional Info */}
        {(data.careerObjective || data.experience || data.languages) && (
          <section className="mt-5 space-y-1.5">
            <h2 className="border-b border-slate-300 bg-slate-100 px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-[#0F4C81]">
              Career &amp; Personal Note
            </h2>
            {data.experience && (
              <p className="text-[11.5px]">
                <strong className="text-slate-900">Professional Summary: </strong>
                {data.experience}
              </p>
            )}
            {data.careerObjective && (
              <p className="text-[11.5px] text-justify text-slate-800">{data.careerObjective}</p>
            )}
            {data.languages && (
              <p className="text-[11.5px]">
                <strong className="text-slate-900">Languages: </strong>
                {data.languages}
              </p>
            )}
          </section>
        )}

        {/* Address & Guardian Contact */}
        <section className="mt-5">
          <h2 className="border-b border-slate-300 bg-slate-100 px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-[#0F4C81]">
            Address &amp; Contact
          </h2>
          <div className="mt-2 space-y-1 text-[11.5px]">
            <div>
              <span className="font-semibold text-slate-700">Present Address:</span>{' '}
              {data.presentAddress || '—'}
            </div>
            <div>
              <span className="font-semibold text-slate-700">Permanent Address:</span>{' '}
              {data.permanentAddress || '—'}
            </div>
            <div>
              <span className="font-semibold text-slate-700">Phone / WhatsApp:</span>{' '}
              <span className="font-mono">{data.phone || '—'}</span>
            </div>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="bg-white text-slate-900 p-8 sm:p-10 text-[12px] leading-relaxed font-sans max-w-[794px] mx-auto">
      {/* Header Row with Photo */}
      <div className="flex items-start justify-between gap-6 border-b-2 border-[#0F4C81] pb-4">
        <div className="space-y-1">
          <div className="text-[10px] font-semibold tracking-wider text-[#0F4C81] uppercase">
            Curriculum Vitae
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {data.fullName || 'YOUR FULL NAME'}
          </h1>
          <p className="text-slate-700">{data.presentAddress || 'Present Address'}</p>
          <div className="flex flex-wrap gap-x-4 gap-y-0.5 pt-1 text-slate-700 font-mono text-[11px]">
            <span>Mobile: {data.phone || '+880 1XXX-XXXXXX'}</span>
            <span>Email: {data.email || 'email@example.com'}</span>
          </div>
        </div>

        <div className="h-[135px] w-[110px] shrink-0 overflow-hidden border border-slate-400 bg-slate-50 flex items-center justify-center">
          {data.photoUrl ? (
            <img
              src={data.photoUrl}
              alt="Applicant"
              className="h-full w-full object-cover"
            />
          ) : (
            <span className="text-[10px] text-slate-400 text-center px-2">
              Passport Photo
            </span>
          )}
        </div>
      </div>

      {/* Career Objective */}
      {data.careerObjective && (
        <section className="mt-4">
          <h2 className="border-b border-slate-300 bg-slate-100 px-2 py-1 text-xs font-bold uppercase tracking-wide text-[#0F4C81]">
            Career Objective
          </h2>
          <p className="mt-2 text-slate-800 text-justify">{data.careerObjective}</p>
        </section>
      )}

      {/* Educational Qualifications */}
      <section className="mt-4">
        <h2 className="border-b border-slate-300 bg-slate-100 px-2 py-1 text-xs font-bold uppercase tracking-wide text-[#0F4C81]">
          Educational Qualifications
        </h2>
        <table className="mt-2 w-full border-collapse border border-slate-300 text-left text-[11.5px]">
          <thead>
            <tr className="bg-slate-50 text-slate-900">
              <th className="border border-slate-300 px-2 py-1.5 font-semibold">Exam / Degree</th>
              <th className="border border-slate-300 px-2 py-1.5 font-semibold">Group / Subject</th>
              <th className="border border-slate-300 px-2 py-1.5 font-semibold">Board / University</th>
              <th className="border border-slate-300 px-2 py-1.5 font-semibold text-center">Year</th>
              <th className="border border-slate-300 px-2 py-1.5 font-semibold text-center">GPA / CGPA</th>
            </tr>
          </thead>
          <tbody>
            {data.educations.map((row) => (
              <tr key={row.id}>
                <td className="border border-slate-300 px-2 py-1.5 font-medium">{row.exam}</td>
                <td className="border border-slate-300 px-2 py-1.5">{row.group}</td>
                <td className="border border-slate-300 px-2 py-1.5">{row.board}</td>
                <td className="border border-slate-300 px-2 py-1.5 text-center font-mono tabular-nums">{row.year}</td>
                <td className="border border-slate-300 px-2 py-1.5 text-center font-mono tabular-nums">{row.gpa}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Experience & Skills */}
      {(data.experience || data.computerSkills || data.languages) && (
        <section className="mt-4 space-y-2">
          <h2 className="border-b border-slate-300 bg-slate-100 px-2 py-1 text-xs font-bold uppercase tracking-wide text-[#0F4C81]">
            Skills &amp; Experience
          </h2>
          {data.experience && (
            <p>
              <strong className="text-slate-900">Work Experience: </strong>
              {data.experience}
            </p>
          )}
          {data.computerSkills && (
            <p>
              <strong className="text-slate-900">Computer Literacy: </strong>
              {data.computerSkills}
            </p>
          )}
          {data.languages && (
            <p>
              <strong className="text-slate-900">Language Proficiency: </strong>
              {data.languages}
            </p>
          )}
        </section>
      )}

      {/* Personal Information */}
      <section className="mt-4">
        <h2 className="border-b border-slate-300 bg-slate-100 px-2 py-1 text-xs font-bold uppercase tracking-wide text-[#0F4C81]">
          Personal Information
        </h2>
        <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1.5 text-[11.5px]">
          <div><span className="font-semibold">Father&apos;s Name:</span> {data.fatherName}</div>
          <div><span className="font-semibold">Mother&apos;s Name:</span> {data.motherName}</div>
          <div><span className="font-semibold">Date of Birth:</span> <span className="font-mono">{data.dob}</span></div>
          <div><span className="font-semibold">National ID No:</span> <span className="font-mono">{data.nidNo}</span></div>
          <div><span className="font-semibold">Religion:</span> {data.religion}</div>
          <div><span className="font-semibold">Marital Status:</span> {data.maritalStatus}</div>
          <div><span className="font-semibold">Nationality:</span> {data.nationality}</div>
          <div><span className="font-semibold">Blood Group:</span> {data.bloodGroup}</div>
          <div className="col-span-2">
            <span className="font-semibold">Permanent Address:</span> {data.permanentAddress}
          </div>
        </div>
      </section>

      {/* Declaration & Signature */}
      <section className="mt-6">
        <p className="text-[11px] text-slate-700">
          I hereby declare that all information stated above is true and accurate to the best of my knowledge and belief.
        </p>
        <div className="mt-10 flex items-end justify-between text-[11px]">
          <div>
            <div className="border-t border-slate-400 pt-1 w-32 text-center">Date</div>
          </div>
          <div>
            <div className="border-t border-slate-400 pt-1 w-44 text-center font-semibold">
              Signature ({data.fullName || 'Applicant'})
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

export const CashMemoPrintableSheet: React.FC<{
  receipt: PosTransaction;
  shopProfile: ShopProfile;
}> = ({ receipt, shopProfile }) => {
  const words = formatTakaInWords(receipt.total);
  const dateStr = new Date(receipt.createdAt).toLocaleString('en-BD', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  return (
    <div className="bg-white text-slate-900 p-6 sm:p-8 max-w-[540px] mx-auto border border-slate-200 font-sans text-xs">
      {/* Brand Header */}
      <div className="border-b-2 border-[#0F4C81] pb-3 text-center">
        <h1 className="text-xl font-bold text-[#0F4C81] tracking-tight">
          {shopProfile.shopName || 'AbirStudio AI - Digital Studio Suite'}
        </h1>
        <p className="text-[11px] font-medium text-slate-600">{shopProfile.tagline}</p>
        <p className="text-[11px] text-slate-500 mt-0.5">
          {shopProfile.address} · Mobile: {shopProfile.phone}
        </p>
      </div>

      {/* Invoice Meta */}
      <div className="mt-3 flex items-center justify-between border-b border-slate-200 pb-2.5">
        <div className="space-y-0.5">
          <div>
            <span className="text-slate-500">Customer: </span>
            <span className="font-semibold text-slate-900">
              {receipt.customerName || 'Walk-in Customer'}
            </span>
          </div>
          {receipt.customerPhone && (
            <div className="font-mono text-[11px] text-slate-600">
              Phone: {receipt.customerPhone}
            </div>
          )}
        </div>
        <div className="text-right space-y-0.5">
          <div className="font-mono font-semibold text-[#0F4C81]">
            Memo #{receipt.invoiceNo}
          </div>
          <div className="text-[11px] text-slate-500">{dateStr}</div>
        </div>
      </div>

      {/* Items Table */}
      <table className="mt-3 w-full border-collapse text-left">
        <thead>
          <tr className="border-b border-slate-300 bg-slate-50 text-[11px] font-semibold text-slate-700">
            <th className="py-1.5 px-2">#</th>
            <th className="py-1.5 px-2">Service / Item</th>
            <th className="py-1.5 px-2 text-right">Rate</th>
            <th className="py-1.5 px-2 text-center">Qty</th>
            <th className="py-1.5 px-2 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {receipt.items.map((item, idx) => (
            <tr key={item.id} className="border-b border-slate-100">
              <td className="py-1.5 px-2 font-mono text-slate-500">{idx + 1}</td>
              <td className="py-1.5 px-2 font-medium text-slate-800">{item.name}</td>
              <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                ৳{item.rate.toFixed(0)}
              </td>
              <td className="py-1.5 px-2 text-center font-mono tabular-nums">
                {item.qty}
              </td>
              <td className="py-1.5 px-2 text-right font-mono tabular-nums font-medium">
                ৳{(item.rate * item.qty).toFixed(0)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Totals */}
      <div className="mt-3 flex justify-end">
        <div className="w-56 space-y-1 text-xs">
          <div className="flex justify-between text-slate-600">
            <span>Subtotal</span>
            <span className="font-mono tabular-nums">৳{receipt.subtotal.toFixed(0)}</span>
          </div>
          {receipt.discount > 0 && (
            <div className="flex justify-between text-slate-600">
              <span>Discount</span>
              <span className="font-mono tabular-nums">- ৳{receipt.discount.toFixed(0)}</span>
            </div>
          )}
          <div className="flex justify-between border-t border-slate-300 pt-1 text-sm font-bold text-slate-900">
            <span>Net Payable</span>
            <span className="font-mono tabular-nums">৳{receipt.total.toFixed(0)}</span>
          </div>
          <div className="flex justify-between text-emerald-700">
            <span>Paid ({receipt.paymentMethod})</span>
            <span className="font-mono tabular-nums">৳{receipt.paid.toFixed(0)}</span>
          </div>
          <div className="flex justify-between font-semibold text-slate-800">
            <span>{receipt.due > 0 ? 'Balance Due' : 'Change'}</span>
            <span className="font-mono tabular-nums">
              ৳{Math.abs(receipt.due).toFixed(0)}
            </span>
          </div>
        </div>
      </div>

      <div className="mt-3 rounded bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-700">
        <span className="font-semibold">In Words: </span>
        {words.english}
      </div>

      <div className="mt-6 flex items-end justify-between border-t border-dashed border-slate-300 pt-3 text-[11px] text-slate-500">
        <span>Thank you for choosing AbirStudio AI!</span>
        <span className="border-t border-slate-400 pt-0.5 px-3 text-slate-700">
          Authorized Signature
        </span>
      </div>
    </div>
  );
};
