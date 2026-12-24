// Execute isolated UI helpers with the same language API as the board.
exports.localized = (...args) => {
 const body=args.pop();
 return new Function('tr','isEnglish','uiText',...args,body)
   .bind(null, zh=>zh, ()=>false, value=>value);
};
